use axum::{
    extract::{FromRef, FromRequestParts},
    http::{header::AUTHORIZATION, request::Parts},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use loco_rs::{
    app::AppContext,
    auth::jwt::{JWT, JWTAlgorithm},
    config::Config,
};
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::common::error::ApiError;

pub const OTP_TTL_SECONDS: i64 = 300;
pub const OTP_MAX_FAILED_ATTEMPTS: i16 = 5;
pub const OTP_RATE_LIMIT_MAX_REQUESTS: i64 = 5;
pub const OTP_RATE_LIMIT_WINDOW_SECONDS: i64 = 900;
pub const JWT_EXPIRATION_SECONDS: u64 = 7 * 24 * 60 * 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct AuthenticatedUser {
    pub user_id: Uuid,
}

impl<S> FromRequestParts<S> for AuthenticatedUser
where
    AppContext: FromRef<S>,
    S: Send + Sync,
{
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Self::Rejection> {
        let header_value = parts
            .headers
            .get(AUTHORIZATION)
            .ok_or_else(|| ApiError::unauthorized("UNAUTHORIZED", "Missing Authorization header"))?
            .to_str()
            .map_err(|_| ApiError::unauthorized("UNAUTHORIZED", "Invalid Authorization header"))?;

        let (scheme, token) = header_value
            .trim()
            .split_once(char::is_whitespace)
            .ok_or_else(|| {
                ApiError::unauthorized("UNAUTHORIZED", "Authorization header must use Bearer token")
            })?;
        if !scheme.eq_ignore_ascii_case("bearer") {
            return Err(ApiError::unauthorized(
                "UNAUTHORIZED",
                "Authorization header must use Bearer token",
            ));
        }
        let token = token.trim();
        if token.is_empty() || token.chars().any(char::is_whitespace) {
            return Err(ApiError::unauthorized(
                "UNAUTHORIZED",
                "Authorization bearer token is missing or malformed",
            ));
        }

        let ctx = AppContext::from_ref(state);
        let (secret, _) = jwt_config(&ctx.config)?;
        let user_id = verify_jwt(&secret, token)?;
        Ok(Self { user_id })
    }
}

pub fn jwt_config(config: &Config) -> Result<(String, u64), ApiError> {
    let jwt = config
        .auth
        .as_ref()
        .and_then(|auth| auth.jwt.as_ref())
        .ok_or_else(|| ApiError::internal("AUTH_CONFIG_MISSING", "JWT configuration is missing"))?;
    if jwt.secret.trim().is_empty() {
        return Err(ApiError::internal(
            "AUTH_CONFIG_MISSING",
            "JWT secret is not configured",
        ));
    }
    let expiration = if jwt.expiration == 0 {
        JWT_EXPIRATION_SECONDS
    } else {
        jwt.expiration
    };
    Ok((jwt.secret.clone(), expiration))
}

pub fn dev_otp_config(config: &Config) -> (bool, Option<String>) {
    let Some(settings) = config.settings.as_ref() else {
        return (false, None);
    };
    let enabled = match settings.get("enable_dev_otp") {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"),
        _ => false,
    };
    let code = match settings.get("dev_otp_code") {
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        _ => None,
    };
    (enabled, code)
}

fn loco_jwt(secret: &str) -> JWT {
    let encoded_secret = STANDARD.encode(secret.as_bytes());
    JWT::new(&encoded_secret).algorithm(JWTAlgorithm::HS256)
}

pub fn issue_jwt(secret: &str, user_id: Uuid, expiration_seconds: u64) -> Result<String, ApiError> {
    let mut claims = Map::new();
    claims.insert("sub".to_string(), Value::String(user_id.to_string()));
    loco_jwt(secret)
        .generate_token(expiration_seconds, user_id.to_string(), claims)
        .map_err(|err| {
            tracing::error!(error = %err, "failed to sign JWT");
            ApiError::internal("TOKEN_SIGN_ERROR", "Failed to issue authentication token")
        })
}

pub fn verify_jwt(secret: &str, token: &str) -> Result<Uuid, ApiError> {
    let token_data = loco_jwt(secret).validate(token).map_err(|_| {
        ApiError::unauthorized("UNAUTHORIZED", "Invalid or expired authentication token")
    })?;
    Uuid::parse_str(&token_data.claims.pid).map_err(|_| {
        ApiError::unauthorized("UNAUTHORIZED", "Invalid user identifier in authentication token")
    })
}

pub fn normalize_phone(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_PHONE",
            "Phone number is required",
        ));
    }

    let mut cleaned = String::with_capacity(trimmed.len());
    for (idx, ch) in trimmed.chars().enumerate() {
        match ch {
            ' ' | '-' | '(' | ')' => continue,
            '+' if idx == 0 => cleaned.push('+'),
            '0'..='9' => cleaned.push(ch),
            _ => {
                return Err(ApiError::bad_request(
                    "INVALID_PHONE",
                    "Enter a valid phone number",
                ));
            }
        }
    }

    let digits = if let Some(rest) = cleaned.strip_prefix('+') {
        rest.to_string()
    } else if let Some(rest) = cleaned.strip_prefix("00") {
        rest.to_string()
    } else if cleaned.len() == 11 && cleaned.starts_with('0') {
        format!("234{}", &cleaned[1..])
    } else if cleaned.len() == 13 && cleaned.starts_with("234") {
        cleaned
    } else {
        return Err(ApiError::bad_request(
            "INVALID_PHONE",
            "Enter a valid phone number with country code",
        ));
    };

    if !(8..=15).contains(&digits.len())
        || digits.starts_with('0')
        || !digits.bytes().all(|b| b.is_ascii_digit())
    {
        return Err(ApiError::bad_request(
            "INVALID_PHONE",
            "Enter a valid phone number",
        ));
    }

    if let Some(national) = digits.strip_prefix("234") {
        if national.len() != 10 || national.starts_with('0') {
            return Err(ApiError::bad_request(
                "INVALID_PHONE",
                "Enter a valid Nigerian phone number",
            ));
        }
    }

    Ok(format!("+{digits}"))
}

pub fn normalize_email(raw: &str) -> Result<String, ApiError> {
    let email = raw.trim().to_ascii_lowercase();
    if email.is_empty() || email.chars().any(char::is_whitespace) {
        return Err(ApiError::bad_request(
            "INVALID_EMAIL",
            "Enter a valid email address",
        ));
    }
    let Some((local, domain)) = email.split_once('@') else {
        return Err(ApiError::bad_request(
            "INVALID_EMAIL",
            "Enter a valid email address",
        ));
    };
    if local.is_empty()
        || domain.is_empty()
        || domain.contains('@')
        || !domain.contains('.')
        || domain.split('.').any(str::is_empty)
    {
        return Err(ApiError::bad_request(
            "INVALID_EMAIL",
            "Enter a valid email address",
        ));
    }
    Ok(email)
}

pub fn generate_otp_code() -> String {
    const LIMIT: u32 = (u32::MAX / 10_000) * 10_000;
    loop {
        let bytes = Uuid::new_v4().into_bytes();
        let value = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        if value < LIMIT {
            return format!("{:04}", value % 10_000);
        }
    }
}

pub fn hash_otp_code(otp_id: Uuid, code: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(otp_id.as_bytes());
    hasher.update(b":");
    hasher.update(code.trim().as_bytes());
    hex::encode(hasher.finalize())
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

#[cfg(test)]
mod tests {
    use super::normalize_phone;

    #[test]
    fn normalize_phone_accepts_nigerian_formats() {
        assert_eq!(normalize_phone("08012345678").unwrap(), "+2348012345678");
        assert_eq!(normalize_phone("+2348012345678").unwrap(), "+2348012345678");
        assert_eq!(normalize_phone("002348012345678").unwrap(), "+2348012345678");
        assert_eq!(normalize_phone("2348012345678").unwrap(), "+2348012345678");
        assert_eq!(
            normalize_phone("+234 801 234-5678").unwrap(),
            "+2348012345678"
        );
    }

    #[test]
    fn normalize_phone_accepts_international_e164() {
        assert_eq!(
            normalize_phone("+44 7700 900123").unwrap(),
            "+447700900123"
        );
        assert_eq!(
            normalize_phone("+1 (415) 555-2671").unwrap(),
            "+14155552671"
        );
        assert_eq!(
            normalize_phone("+233 24 123 4567").unwrap(),
            "+233241234567"
        );
        assert_eq!(
            normalize_phone("+254 712 345 678").unwrap(),
            "+254712345678"
        );
        assert_eq!(
            normalize_phone("00447700900123").unwrap(),
            "+447700900123"
        );
    }

    #[test]
    fn normalize_phone_rejects_invalid_inputs() {
        assert!(normalize_phone("").is_err());
        assert!(normalize_phone("   ").is_err());
        assert!(normalize_phone("12345").is_err());
        assert!(normalize_phone("+0123456789").is_err());
        assert!(normalize_phone("+1234567").is_err());
        assert!(normalize_phone("+1234567890123456").is_err());
        assert!(normalize_phone("+44abc1234567").is_err());
        assert!(normalize_phone("+23480123").is_err());
        assert!(normalize_phone("+23408012345678").is_err());
    }
}
