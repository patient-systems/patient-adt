use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use patient_adt_shared::{
    API_PREFIX_V1, APP_TECHNICAL_NAME, DISCOVERY_MAGIC, DISCOVERY_PROBE_MESSAGE, DiscoveryBeacon,
};
use tokio::net::UdpSocket;
use tokio::sync::watch;

use crate::state::AppState;

/// Spawns the zero-config LAN discovery service:
/// 1) Listens for direct UDP probe messages (`patient-adt:discover:v1`) and replies immediately.
/// 2) Periodically broadcasts a lightweight `DiscoveryBeacon` to `255.255.255.255:<port>`.
pub async fn run_discovery_loop(state: AppState, mut shutdown_rx: watch::Receiver<bool>) {
    if !state.config.discovery_enabled {
        tracing::info!("LAN UDP discovery disabled by configuration");
        return;
    }

    let port = state.config.discovery_port;
    let bind_addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), port);
    let socket = match UdpSocket::bind(bind_addr).await {
        Ok(s) => s,
        Err(err) => {
            tracing::warn!(port, error = %err, "Failed to bind LAN discovery UDP socket; clients must use manual IP fallback");
            return;
        }
    };

    if let Err(err) = socket.set_broadcast(true) {
        tracing::warn!(error = %err, "Failed to enable SO_BROADCAST on discovery socket");
    }

    let broadcast_target = SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), port);
    let mut recv_buf = [0u8; 512];
    let mut ticker = tokio::time::interval(Duration::from_secs(2));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    tracing::info!(port, "LAN UDP discovery listener and beacon active");

    loop {
        tokio::select! {
            changed = shutdown_rx.changed() => {
                if changed.is_err() || *shutdown_rx.borrow() {
                    tracing::info!("LAN UDP discovery shutting down");
                    break;
                }
            }
            _ = ticker.tick() => {
                if let Some(payload) = build_beacon_json(&state).await
                    && let Err(err) = socket.send_to(payload.as_bytes(), broadcast_target).await
                {
                    tracing::debug!(error = %err, "UDP discovery broadcast send skipped");
                }
            }
            recv = socket.recv_from(&mut recv_buf) => {
                if let Ok((len, src)) = recv
                    && let Ok(msg) = std::str::from_utf8(&recv_buf[..len])
                    && msg.trim() == DISCOVERY_PROBE_MESSAGE
                    && let Some(payload) = build_beacon_json(&state).await
                    && let Err(err) = socket.send_to(payload.as_bytes(), src).await
                {
                    tracing::debug!(peer = %src, error = %err, "UDP discovery reply send failed");
                }
            }
        }
    }
}

async fn build_beacon_json(state: &AppState) -> Option<String> {
    let hospital_name = state.hospital_name_cache.read().await.clone();
    let beacon = DiscoveryBeacon {
        magic: DISCOVERY_MAGIC.to_string(),
        service: APP_TECHNICAL_NAME.to_string(),
        server_name: state.config.server_display_name.clone(),
        http_port: state.config.port,
        api_version: API_PREFIX_V1.to_string(),
        server_version: env!("CARGO_PKG_VERSION").to_string(),
        hospital_name,
    };
    match serde_json::to_string(&beacon) {
        Ok(json) => Some(json),
        Err(err) => {
            tracing::error!(error = %err, "Failed to serialize UDP discovery beacon");
            None
        }
    }
}

/// Discovers local IPv4 addresses for display in the Admin diagnostics panel
/// without adding external network-interface crate dependencies.
pub fn detect_local_ipv4s() -> Vec<String> {
    let mut ips = Vec::new();
    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0")
        && sock.connect("192.0.2.1:80").is_ok()
        && let Ok(local_addr) = sock.local_addr()
        && !local_addr.ip().is_loopback()
    {
        ips.push(local_addr.ip().to_string());
    }
    if ips.is_empty() {
        ips.push("127.0.0.1".to_string());
    }
    ips
}
