use argon2::{
    Argon2,
    password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString},
};
use uuid::Uuid;

use crate::common::error::ApiError;

pub fn validate_password_rules(password: &str) -> Result<(), ApiError> {
    if password.chars().count() < 8 {
        return Err(ApiError::unprocessable_entity(
            "WEAK_PASSWORD",
            "Password must be at least 8 characters long.",
        ));
    }
    if !password.chars().any(|c| c.is_ascii_uppercase()) {
        return Err(ApiError::unprocessable_entity(
            "WEAK_PASSWORD",
            "Password must contain at least one uppercase letter.",
        ));
    }
    if !password.chars().any(|c| c.is_ascii_punctuation()) {
        return Err(ApiError::unprocessable_entity(
            "WEAK_PASSWORD",
            "Password must contain at least one special character.",
        ));
    }
    Ok(())
}

pub fn hash_password(password: &str) -> Result<String, ApiError> {
    let salt_bytes = Uuid::new_v4().into_bytes();
    let salt = SaltString::encode_b64(&salt_bytes).map_err(|err| {
        tracing::error!(error = %err, "failed to encode password salt");
        ApiError::internal("PASSWORD_HASH_ERROR", "Failed to secure password.")
    })?;
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
        .map_err(|err| {
            tracing::error!(error = %err, "failed to hash password");
            ApiError::internal("PASSWORD_HASH_ERROR", "Failed to secure password.")
        })
}

pub fn verify_password(password: &str, stored_hash: &str) -> bool {
    let Ok(parsed) = PasswordHash::new(stored_hash) else {
        return false;
    };
    Argon2::default()
        .verify_password(password.as_bytes(), &parsed)
        .is_ok()
}

#[cfg(test)]
mod tests {
    use super::validate_password_rules;

    #[test]
    fn validate_password_rules_accepts_all_ascii_special_characters() {
        for pw in [
            "Password!",
            "Pass.word",
            "Pass#123",
            "Password@",
            "Pass&word",
            "Pass$word",
            "Pass%word",
            "Pass'word",
            "Pass;word",
            "Pass_word",
            "Pass-word",
        ] {
            assert!(
                validate_password_rules(pw).is_ok(),
                "expected {pw} to be valid"
            );
        }
    }

    #[test]
    fn validate_password_rules_rejects_missing_requirements() {
        assert!(validate_password_rules("Short!").is_err());
        assert!(validate_password_rules("lowercase@").is_err());
        assert!(validate_password_rules("Password1").is_err());
    }
}
