use semver::Version;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClientVersionStatus {
    Current,
    UpdateRecommended,
    UpgradeRequired,
}

/// Compares client version against server version and `MIN_SUPPORTED_CLIENT_VERSION`.
/// Missing or malformed client versions are treated conservatively as `UpgradeRequired`
/// unless they match during health/update routes (which bypass this guard).
pub fn evaluate_client_version(
    client_version_raw: Option<&str>,
    min_supported: &Version,
    server_version: &Version,
) -> (ClientVersionStatus, String) {
    let Some(raw) = client_version_raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return (
            ClientVersionStatus::UpgradeRequired,
            "غير معروف".to_string(),
        );
    };

    let Ok(client) = Version::parse(raw) else {
        return (ClientVersionStatus::UpgradeRequired, raw.to_string());
    };

    if client < *min_supported {
        (ClientVersionStatus::UpgradeRequired, client.to_string())
    } else if client < *server_version {
        (ClientVersionStatus::UpdateRecommended, client.to_string())
    } else {
        (ClientVersionStatus::Current, client.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enforces_min_version_and_recommends_updates() {
        let min = Version::parse("0.2.0").unwrap();
        let server = Version::parse("0.4.0").unwrap();

        assert_eq!(
            evaluate_client_version(Some("0.1.9"), &min, &server).0,
            ClientVersionStatus::UpgradeRequired
        );
        assert_eq!(
            evaluate_client_version(Some("0.2.0"), &min, &server).0,
            ClientVersionStatus::UpdateRecommended
        );
        assert_eq!(
            evaluate_client_version(Some("0.4.0"), &min, &server).0,
            ClientVersionStatus::Current
        );
        assert_eq!(
            evaluate_client_version(Some("0.5.0"), &min, &server).0,
            ClientVersionStatus::Current
        );
        assert_eq!(
            evaluate_client_version(None, &min, &server).0,
            ClientVersionStatus::UpgradeRequired
        );
        assert_eq!(
            evaluate_client_version(Some("invalid"), &min, &server).0,
            ClientVersionStatus::UpgradeRequired
        );
    }
}
