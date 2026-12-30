use std::fmt;

use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Map, Value};

#[derive(Debug, Clone)]
pub enum ApiError {
    BadRequest {
        code: String,
        message: String,
    },
    Unauthorized {
        code: String,
        message: String,
    },
    Forbidden {
        code: String,
        message: String,
    },
    NotFound {
        code: String,
        message: String,
    },
    MethodNotAllowed {
        code: String,
        message: String,
    },
    Conflict {
        code: String,
        message: String,
        extra: Option<Value>,
    },
    UnprocessableEntity {
        code: String,
        message: String,
    },
    TooManyRequests {
        code: String,
        message: String,
    },
    PayloadTooLarge {
        code: String,
        message: String,
    },
    Internal {
        code: String,
        message: String,
    },
}

impl ApiError {
    pub fn bad_request(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::BadRequest {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn unauthorized(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Unauthorized {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn forbidden(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Forbidden {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn not_found(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::NotFound {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn method_not_allowed(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::MethodNotAllowed {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn conflict(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Conflict {
            code: code.into(),
            message: message.into(),
            extra: None,
        }
    }

    pub fn conflict_with_data(
        code: impl Into<String>,
        message: impl Into<String>,
        extra: Value,
    ) -> Self {
        Self::Conflict {
            code: code.into(),
            message: message.into(),
            extra: Some(extra),
        }
    }

    pub fn unprocessable_entity(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::UnprocessableEntity {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn too_many_requests(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::TooManyRequests {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn payload_too_large(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::PayloadTooLarge {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn internal(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Internal {
            code: code.into(),
            message: message.into(),
        }
    }

    fn parts(&self) -> (StatusCode, &str, &str, Option<&Value>) {
        match self {
            Self::BadRequest { code, message } => (StatusCode::BAD_REQUEST, code, message, None),
            Self::Unauthorized { code, message } => (StatusCode::UNAUTHORIZED, code, message, None),
            Self::Forbidden { code, message } => (StatusCode::FORBIDDEN, code, message, None),
            Self::NotFound { code, message } => (StatusCode::NOT_FOUND, code, message, None),
            Self::MethodNotAllowed { code, message } => {
                (StatusCode::METHOD_NOT_ALLOWED, code, message, None)
            }
            Self::Conflict {
                code,
                message,
                extra,
            } => (StatusCode::CONFLICT, code, message, extra.as_ref()),
            Self::UnprocessableEntity { code, message } => {
                (StatusCode::UNPROCESSABLE_ENTITY, code, message, None)
            }
            Self::TooManyRequests { code, message } => {
                (StatusCode::TOO_MANY_REQUESTS, code, message, None)
            }
            Self::PayloadTooLarge { code, message } => {
                (StatusCode::PAYLOAD_TOO_LARGE, code, message, None)
            }
            Self::Internal { code, message } => {
                (StatusCode::INTERNAL_SERVER_ERROR, code, message, None)
            }
        }
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let (_, code, message, _) = self.parts();
        write!(f, "{code}: {message}")
    }
}

impl std::error::Error for ApiError {}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code, message, extra) = self.parts();
        let mut error_obj = Map::new();
        error_obj.insert("code".to_string(), Value::String(code.to_string()));
        error_obj.insert("message".to_string(), Value::String(message.to_string()));
        if let Some(Value::Object(extra_map)) = extra {
            for (key, value) in extra_map {
                if key != "code" && key != "message" {
                    error_obj.insert(key.clone(), value.clone());
                }
            }
        }
        let mut root = Map::new();
        root.insert("error".to_string(), Value::Object(error_obj));
        (status, Json(Value::Object(root))).into_response()
    }
}

pub async fn not_found_handler() -> ApiError {
    ApiError::not_found("NOT_FOUND", "The requested resource was not found")
}

pub async fn method_not_allowed_handler() -> ApiError {
    ApiError::method_not_allowed("METHOD_NOT_ALLOWED", "HTTP method not allowed for this resource")
}
