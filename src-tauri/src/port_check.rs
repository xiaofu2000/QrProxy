use std::collections::HashSet;
use std::net::{IpAddr, Ipv4Addr, SocketAddrV4, TcpListener};

use crate::models::{NetworkInterfaceInfo, PortCheckResult};

/// 允许用户配置的最小本地端口号（避免需要管理员/root 权限的特权端口）
pub const MIN_USER_PORT: u16 = 1024;

/// 检测指定端口是否可绑定监听
///
/// 参数 `owned_ports` 表示当前已由本程序内核占用的端口列表，
/// 编辑已有启用端口时不应将其误判为“端口被占用”。
pub fn check_port_available(port: u16, allow_lan: bool, owned_ports: &[u16]) -> PortCheckResult {
    if port < MIN_USER_PORT {
        return PortCheckResult {
            port,
            available: false,
            reason: Some(format!("端口号需在 {} - 65535 之间（无需管理员权限）", MIN_USER_PORT)),
        };
    }

    if owned_ports.contains(&port) {
        return PortCheckResult {
            port,
            available: true,
            reason: None,
        };
    }

    let bind_ip = if allow_lan {
        Ipv4Addr::UNSPECIFIED
    } else {
        Ipv4Addr::LOCALHOST
    };

    // 优先尝试目标监听地址，若仅本机监听失败也明确返回占用提示
    match TcpListener::bind(SocketAddrV4::new(bind_ip, port)) {
        Ok(listener) => {
            drop(listener);
            // 当监听 0.0.0.0 时，额外探测 127.0.0.1 以兼容不同系统的端口复用策略
            if allow_lan {
                if let Err(err) = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, port)) {
                    return PortCheckResult {
                        port,
                        available: false,
                        reason: Some(format!("本地端口 {} 已被其他进程占用（{}）", port, err)),
                    };
                }
            }
            PortCheckResult {
                port,
                available: true,
                reason: None,
            }
        }
        Err(err) => PortCheckResult {
            port,
            available: false,
            reason: Some(format!("端口 {} 已被其他程序占用（{}）", port, err)),
        },
    }
}

/// 申请一个临时可用的本机高端口，供 mihomo REST API 控制端使用
pub fn find_free_local_port() -> Result<u16, String> {
    let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0))
        .map_err(|e| format!("无法为内核分配本机控制端口：{}", e))?;
    let port = listener
        .local_addr()
        .map_err(|e| format!("读取分配的控制端口失败：{}", e))?
        .port();
    drop(listener);
    Ok(port)
}

/// 获取本机局域网 IPv4 地址，用于开启局域网共享时展示和复制
pub fn detect_lan_ip() -> Option<String> {
    match local_ip_address::local_ip() {
        Ok(IpAddr::V4(ip)) if !ip.is_loopback() => Some(ip.to_string()),
        _ => None,
    }
}

/// 枚举本机可用的 IPv4 网卡列表，物理网卡优先排在前面（兼容 macOS 与 Windows）
pub fn list_network_interfaces() -> Vec<NetworkInterfaceInfo> {
    let Ok(ifas) = local_ip_address::list_afinet_netifas() else {
        return Vec::new();
    };

    let mut seen: HashSet<String> = HashSet::new();
    let mut result: Vec<NetworkInterfaceInfo> = Vec::new();

    for (name, ip) in ifas {
        let IpAddr::V4(v4) = ip else {
            continue;
        };
        if v4.is_loopback() || v4.is_link_local() {
            continue;
        }
        if !seen.insert(name.clone()) {
            continue;
        }

        let lower = name.to_ascii_lowercase();
        let is_virtual = lower.starts_with("utun")
            || lower.starts_with("tun")
            || lower.starts_with("tap")
            || lower.starts_with("wg")
            || lower.starts_with("bridge")
            || lower.starts_with("awdl")
            || lower.starts_with("llw")
            || lower.starts_with("veth")
            || lower.starts_with("docker")
            || lower.contains("virtual")
            || lower.contains("vmware")
            || lower.contains("hyper-v")
            || lower.contains("tailscale")
            || lower.contains("wintun");

        result.push(NetworkInterfaceInfo {
            name,
            ip: v4.to_string(),
            is_virtual,
        });
    }

    // 物理网卡优先，其次按网卡名称排序（en0 会自然排在最前）
    result.sort_by(|a, b| a.is_virtual.cmp(&b.is_virtual).then_with(|| a.name.cmp(&b.name)));
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_reject_privileged_port() {
        let res = check_port_available(80, false, &[]);
        assert!(!res.available);
        assert!(res.reason.is_some());
    }

    #[test]
    fn test_detect_occupied_port_and_owned_bypass() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let occupied_port = listener.local_addr().unwrap().port();

        let blocked = check_port_available(occupied_port, false, &[]);
        assert!(!blocked.available);

        let allowed = check_port_available(occupied_port, false, &[occupied_port]);
        assert!(allowed.available);
    }
}
