use std::fmt;

use serde::{Deserialize, Serialize};

use crate::common::error::ApiError;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RideType {
    GogoBasic,
    GogoLuxury,
    GogoShare,
}

impl RideType {
    pub const ALL: [RideType; 3] = [Self::GogoBasic, Self::GogoLuxury, Self::GogoShare];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::GogoBasic => "gogo_basic",
            Self::GogoLuxury => "gogo_luxury",
            Self::GogoShare => "gogo_share",
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::GogoBasic => "GoGo Basic",
            Self::GogoLuxury => "GoGo Luxury",
            Self::GogoShare => "GoGo Share",
        }
    }

    pub fn parse_db(raw: &str) -> Result<Self, ApiError> {
        match raw {
            "gogo_basic" => Ok(Self::GogoBasic),
            "gogo_luxury" => Ok(Self::GogoLuxury),
            "gogo_share" => Ok(Self::GogoShare),
            other => Err(ApiError::internal(
                "INVALID_RIDE_TYPE",
                format!("Unknown ride type in database: {other}"),
            )),
        }
    }
}

impl fmt::Display for RideType {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RideStatus {
    Scheduled,
    Searching,
    DriverOnTheWay,
    Arrived,
    OnTrip,
    Finished,
    Cancelled,
}

impl RideStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Scheduled => "scheduled",
            Self::Searching => "searching",
            Self::DriverOnTheWay => "driver_on_the_way",
            Self::Arrived => "arrived",
            Self::OnTrip => "on_trip",
            Self::Finished => "finished",
            Self::Cancelled => "cancelled",
        }
    }

    pub fn parse_db(raw: &str) -> Result<Self, ApiError> {
        match raw {
            "scheduled" => Ok(Self::Scheduled),
            "searching" => Ok(Self::Searching),
            "driver_on_the_way" => Ok(Self::DriverOnTheWay),
            "arrived" => Ok(Self::Arrived),
            "on_trip" => Ok(Self::OnTrip),
            "finished" => Ok(Self::Finished),
            "cancelled" => Ok(Self::Cancelled),
            other => Err(ApiError::internal(
                "INVALID_RIDE_STATUS",
                format!("Unknown ride status in database: {other}"),
            )),
        }
    }

    pub fn is_active(self) -> bool {
        matches!(
            self,
            Self::Searching | Self::DriverOnTheWay | Self::Arrived | Self::OnTrip
        )
    }

    pub fn is_terminal(self) -> bool {
        matches!(self, Self::Finished | Self::Cancelled)
    }

    pub fn next_stage(self) -> Option<Self> {
        match self {
            Self::Scheduled => Some(Self::Searching),
            Self::Searching => Some(Self::DriverOnTheWay),
            Self::DriverOnTheWay => Some(Self::Arrived),
            Self::Arrived => Some(Self::OnTrip),
            Self::OnTrip => Some(Self::Finished),
            Self::Finished | Self::Cancelled => None,
        }
    }
}

impl fmt::Display for RideStatus {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

pub fn can_transition(from: RideStatus, to: RideStatus) -> bool {
    match from {
        RideStatus::Scheduled => matches!(to, RideStatus::Searching | RideStatus::Cancelled),
        RideStatus::Searching => matches!(to, RideStatus::DriverOnTheWay | RideStatus::Cancelled),
        RideStatus::DriverOnTheWay => matches!(to, RideStatus::Arrived | RideStatus::Cancelled),
        RideStatus::Arrived => matches!(to, RideStatus::OnTrip | RideStatus::Cancelled),
        RideStatus::OnTrip => matches!(to, RideStatus::Finished | RideStatus::Cancelled),
        RideStatus::Finished | RideStatus::Cancelled => false,
    }
}
