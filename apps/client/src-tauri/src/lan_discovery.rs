use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::{Duration, Instant};

use patient_adt_shared::{
    APP_TECHNICAL_NAME, DEFAULT_DISCOVERY_PORT, DISCOVERY_MAGIC, DISCOVERY_PROBE_MESSAGE,
    DiscoveryBeacon,
};
use serde::Serialize;
use tokio::net::UdpSocket;

#[derive(Debug, Clone, Serialize)]
pub struct DiscoveredServer {
    pub base_url: String,
    pub server_name: String,
    pub server_version: String,
    pub hospital_name: String,
    pub http_port: u16,
    pub latency_ms: u64,
}

/// Collects broadcast targets (global broadcast, loopback, and local /24 subnet broadcast)
/// so discovery succeeds even on multi-NIC / Hyper-V Windows machines.
fn discovery_probe_targets(port: u16) -> Vec<SocketAddr> {
    let mut targets = vec![
        SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), port),
        SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port),
    ];

    if let Ok(sock) = std::net::UdpSocket::bind("0.0.0.0:0")
        && sock.connect("192.0.2.1:80").is_ok()
        && let Ok(SocketAddr::V4(local_addr)) = sock.local_addr()
    {
        let octets = local_addr.ip().octets();
        if !local_addr.ip().is_loopback() {
            let subnet_bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
            let target = SocketAddr::new(IpAddr::V4(subnet_bcast), port);
            if !targets.contains(&target) {
                targets.push(target);
            }
        }
    }

    targets
}

fn parse_discovery_packet(
    bytes: &[u8],
    src: SocketAddr,
    started: Instant,
) -> Option<DiscoveredServer> {
    let beacon = serde_json::from_slice::<DiscoveryBeacon>(bytes).ok()?;
    if beacon.magic != DISCOVERY_MAGIC || beacon.service != APP_TECHNICAL_NAME {
        return None;
    }
    let ip = src.ip();
    Some(DiscoveredServer {
        base_url: format!("http://{ip}:{}", beacon.http_port),
        server_name: beacon.server_name,
        server_version: beacon.server_version,
        hospital_name: beacon.hospital_name,
        http_port: beacon.http_port,
        latency_ms: started.elapsed().as_millis() as u64,
    })
}

/// Zero-config LAN UDP discovery: sends broadcast probes on global/subnet/loopback
/// AND passively listens on the discovery port (when free) to catch periodic server beacons.
#[tauri::command]
pub async fn discover_server(
    discovery_port: Option<u16>,
    timeout_ms: Option<u64>,
) -> Result<Option<DiscoveredServer>, String> {
    let port = discovery_port.unwrap_or(DEFAULT_DISCOVERY_PORT);
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(3200).clamp(800, 10000));

    let probe_socket = UdpSocket::bind(SocketAddr::new(IpAddr::V4(Ipv4Addr::UNSPECIFIED), 0))
        .await
        .map_err(|e| format!("تعذر فتح منفذ الاكتشاف المحلي: {e}"))?;
    probe_socket
        .set_broadcast(true)
        .map_err(|e| format!("تعذر تفعيل البث المحلي: {e}"))?;

    for target in discovery_probe_targets(port) {
        if let Err(err) = probe_socket
            .send_to(DISCOVERY_PROBE_MESSAGE.as_bytes(), target)
            .await
        {
            tracing::debug!(%target, error = %err, "Discovery UDP probe send failed");
        }
    }

    // Best-effort passive beacon listener in case replies to ephemeral ports are filtered.
    let beacon_socket = match UdpSocket::bind(SocketAddr::new(
        IpAddr::V4(Ipv4Addr::UNSPECIFIED),
        port,
    ))
    .await
    {
        Ok(sock) => Some(sock),
        Err(err) => {
            tracing::debug!(port, error = %err, "Passive UDP beacon port busy (expected when running on server PC)");
            None
        }
    };

    let started = Instant::now();
    let deadline = started + timeout;
    let mut probe_buf = [0u8; 1024];
    let mut beacon_buf = [0u8; 1024];

    while Instant::now() < deadline {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if let Some(ref b_sock) = beacon_socket {
            tokio::select! {
                _ = tokio::time::sleep(remaining) => break,
                res = probe_socket.recv_from(&mut probe_buf) => {
                    if let Ok((len, src)) = res
                        && let Some(found) = parse_discovery_packet(&probe_buf[..len], src, started)
                    {
                        return Ok(Some(found));
                    }
                }
                res = b_sock.recv_from(&mut beacon_buf) => {
                    if let Ok((len, src)) = res
                        && let Some(found) = parse_discovery_packet(&beacon_buf[..len], src, started)
                    {
                        return Ok(Some(found));
                    }
                }
            }
        } else {
            match tokio::time::timeout(remaining, probe_socket.recv_from(&mut probe_buf)).await {
                Ok(Ok((len, src))) => {
                    if let Some(found) = parse_discovery_packet(&probe_buf[..len], src, started) {
                        return Ok(Some(found));
                    }
                }
                Ok(Err(_)) | Err(_) => break,
            }
        }
    }

    Ok(None)
}
