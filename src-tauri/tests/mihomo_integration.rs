use std::net::TcpStream;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use percent_encoding::{utf8_percent_encode, AsciiSet, NON_ALPHANUMERIC};

const PATH_SEGMENT_SET: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'~');
use serde_json::{json, Value as JsonValue};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener as TokioTcpListener, TcpStream as TokioTcpStream};
use tokio::process::Command;

use qrproxy_lib::config_gen::{
    chain_exit_proxy_name, generate_runtime_yaml, group_name_for_port, hop1_group_name_for_port,
};
use qrproxy_lib::mihomo::extract_connection_ids_for_ports;
use qrproxy_lib::models::{
    AppConfig, AppSettings, ChainHop, DelayStatus, PortMapping, PortMode, ProxyNode,
};
use qrproxy_lib::port_check::find_free_local_port;

/// 查找测试环境中的 mihomo 二进制；若未安装则返回 None
fn find_test_mihomo() -> Option<PathBuf> {
    for path in ["/opt/homebrew/bin/mihomo", "/usr/local/bin/mihomo"] {
        let p = PathBuf::from(path);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn make_node(name: &str, port: u16) -> ProxyNode {
    ProxyNode {
        name: name.to_string(),
        protocol: "socks5".to_string(),
        server: "127.0.0.1".to_string(),
        port,
        subscription_id: "test-sub".to_string(),
        raw_config: json!({
            "name": name,
            "type": "socks5",
            "server": "127.0.0.1",
            "port": port
        }),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    }
}

/// 端到端集成测试：使用真实 mihomo 内核验证
/// 1. 生成的 listeners + 专属策略组 YAML 能正常启动内核并打开本地混合端口；
/// 2. 固定端口通过 REST API 零重载热切换出口节点立即生效；
/// 3. 通过 PUT /configs?force=true 热重载新增端口后，新端口立即开始监听；
/// 4. 停止内核后全部本地监听端口立即释放。
#[tokio::test]
async fn test_real_mihomo_listeners_hot_switch_and_reload() {
    let Some(mihomo_bin) = find_test_mihomo() else {
        eprintln!("未检测到本机 mihomo，跳过真实内核集成测试");
        return;
    };

    let ctrl_port = find_free_local_port().unwrap();
    let p1 = find_free_local_port().unwrap();
    let p2 = find_free_local_port().unwrap();
    let p3 = find_free_local_port().unwrap();
    let ctrl_addr = format!("127.0.0.1:{}", ctrl_port);
    let secret = "integration-test-secret";

    let tmp_dir = std::env::temp_dir().join(format!("qrproxy-it-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_dir);
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let yaml_path = tmp_dir.join("runtime.yaml");

    let mut cfg = AppConfig {
        nodes: vec![
            make_node("美国 洛杉矶 01", 19801),
            make_node("日本 东京 03", 19802),
            make_node("美国 圣何塞 02", 19803),
        ],
        subscriptions: vec![],
        settings: AppSettings::default(),
        ports: vec![
            PortMapping {
                id: "p1".into(),
                port: p1,
                name: "固定测试".into(),
                enabled: true,
                mode: PortMode::Fixed,
                node_name: Some("美国 洛杉矶 01".into()),
                region_filter: None,
                chain_hops: vec![],
                allow_lan: false,
                auth_enabled: false,
                username: None,
                password: None,
            },
            PortMapping {
                id: "p2".into(),
                port: p2,
                name: "美区自动".into(),
                enabled: true,
                mode: PortMode::AutoFastest,
                node_name: None,
                region_filter: Some("美国".into()),
                chain_hops: vec![],
                allow_lan: false,
                auth_enabled: true,
                username: Some("tester".into()),
                password: Some("pass123".into()),
            },
        ],
    };

    let gen1 = generate_runtime_yaml(&cfg, &ctrl_addr, secret).unwrap();
    assert_eq!(gen1.active_ports, vec![p1, p2]);
    std::fs::write(&yaml_path, &gen1.yaml).unwrap();

    let mut child = Command::new(&mihomo_bin)
        .arg("-d")
        .arg(&tmp_dir)
        .arg("-f")
        .arg(&yaml_path)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .expect("启动 mihomo 失败");

    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    // 1. 等待 REST API 就绪
    let mut ready = false;
    for _ in 0..40 {
        if let Ok(resp) = client
            .get(format!("http://{}/version", ctrl_addr))
            .bearer_auth(secret)
            .send()
            .await
        {
            if resp.status().is_success() {
                ready = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(ready, "mihomo 控制接口未在预期时间内就绪");

    // 2. 验证 p1 和 p2 已处于真实 TCP 监听状态
    assert!(
        TcpStream::connect(("127.0.0.1", p1)).is_ok(),
        "端口 p1 应已监听"
    );
    assert!(
        TcpStream::connect(("127.0.0.1", p2)).is_ok(),
        "端口 p2 应已监听"
    );

    // 3. 验证固定端口初始选中节点，并测试零重载热切换
    let grp1 = group_name_for_port(p1);
    let proxies_before: JsonValue = client
        .get(format!("http://{}/proxies", ctrl_addr))
        .bearer_auth(secret)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        proxies_before["proxies"][&grp1]["now"].as_str(),
        Some("美国 洛杉矶 01")
    );

    let encoded_grp1 = utf8_percent_encode(&grp1, NON_ALPHANUMERIC).to_string();
    let switch_resp = client
        .put(format!("http://{}/proxies/{}", ctrl_addr, encoded_grp1))
        .bearer_auth(secret)
        .json(&json!({ "name": "日本 东京 03" }))
        .send()
        .await
        .unwrap();
    assert!(
        switch_resp.status().is_success(),
        "热切换节点 API 返回失败：{}",
        switch_resp.status()
    );

    let proxies_after: JsonValue = client
        .get(format!("http://{}/proxies", ctrl_addr))
        .bearer_auth(secret)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        proxies_after["proxies"][&grp1]["now"].as_str(),
        Some("日本 东京 03")
    );

    // 4. 测试配置热重载：新增 2 跳链式端口 p3，验证监听、dialer-proxy 结构和前置热切换
    cfg.ports.push(PortMapping {
        id: "p3".into(),
        port: p3,
        name: "两跳链式".into(),
        enabled: true,
        mode: PortMode::Fixed,
        node_name: Some("美国 圣何塞 02".into()),
        region_filter: None,
        chain_hops: vec![
            ChainHop {
                mode: PortMode::Fixed,
                node_name: Some("日本 东京 03".into()),
                region_filter: None,
            },
            ChainHop {
                mode: PortMode::Fixed,
                node_name: Some("美国 圣何塞 02".into()),
                region_filter: None,
            },
        ],
        allow_lan: false,
        auth_enabled: false,
        username: None,
        password: None,
    });
    let gen2 = generate_runtime_yaml(&cfg, &ctrl_addr, secret).unwrap();
    std::fs::write(&yaml_path, &gen2.yaml).unwrap();

    let reload_resp = client
        .put(format!("http://{}/configs?force=true", ctrl_addr))
        .bearer_auth(secret)
        .json(&json!({ "path": yaml_path.to_string_lossy() }))
        .send()
        .await
        .unwrap();
    assert!(
        reload_resp.status().is_success(),
        "热重载配置失败：{}",
        reload_resp.status()
    );

    tokio::time::sleep(Duration::from_millis(150)).await;
    assert!(
        TcpStream::connect(("127.0.0.1", p3)).is_ok(),
        "热重载后新增链式端口 p3 应立即开始监听"
    );

    // 验证链式端口前置组与派生落地副本就绪，并测试零重载热切前置中转
    let hop1_grp = hop1_group_name_for_port(p3);
    let final_grp = group_name_for_port(p3);
    let exit_proxy = chain_exit_proxy_name(p3, 2).unwrap();

    let chain_proxies: JsonValue = client
        .get(format!("http://{}/proxies", ctrl_addr))
        .bearer_auth(secret)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        chain_proxies["proxies"][&hop1_grp]["now"].as_str(),
        Some("日本 东京 03")
    );
    assert_eq!(
        chain_proxies["proxies"][&final_grp]["now"].as_str(),
        Some(exit_proxy.as_str())
    );

    let encoded_hop1 = utf8_percent_encode(&hop1_grp, NON_ALPHANUMERIC).to_string();
    let hop1_switch = client
        .put(format!("http://{}/proxies/{}", ctrl_addr, encoded_hop1))
        .bearer_auth(secret)
        .json(&json!({ "name": "美国 洛杉矶 01" }))
        .send()
        .await
        .unwrap();
    assert!(hop1_switch.status().is_success(), "链式前置热切换失败");

    let chain_after: JsonValue = client
        .get(format!("http://{}/proxies", ctrl_addr))
        .bearer_auth(secret)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        chain_after["proxies"][&hop1_grp]["now"].as_str(),
        Some("美国 洛杉矶 01")
    );
    assert_eq!(
        chain_after["proxies"][&final_grp]["now"].as_str(),
        Some(exit_proxy.as_str())
    );

    // 5. 停止内核并验证所有端口释放
    let _ = child.kill().await;
    let _ = child.wait().await;
    tokio::time::sleep(Duration::from_millis(150)).await;

    assert!(
        TcpStream::connect(("127.0.0.1", p1)).is_err(),
        "内核停止后端口 p1 应立即释放"
    );
    assert!(
        TcpStream::connect(("127.0.0.1", p3)).is_err(),
        "内核停止后端口 p3 应立即释放"
    );

    let _ = std::fs::remove_dir_all(&tmp_dir);
}

/// 启动一个极简本地模拟 HTTP CONNECT 上游代理：收到 CONNECT 后返回 200 并持续回声数据，
/// 用于在真实 mihomo 内核上建立可控的持久 TCP 长连接。
async fn spawn_mock_http_upstream() -> (u16, tokio::task::JoinHandle<()>) {
    let listener = TokioTcpListener::bind(("127.0.0.1", 0))
        .await
        .expect("绑定本地模拟上游端口失败");
    let port = listener.local_addr().unwrap().port();

    let handle = tokio::spawn(async move {
        loop {
            let Ok((mut stream, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let mut req_buf = Vec::new();
                let mut chunk = [0u8; 512];
                loop {
                    let Ok(n) = stream.read(&mut chunk).await else {
                        return;
                    };
                    if n == 0 {
                        return;
                    }
                    req_buf.extend_from_slice(&chunk[..n]);
                    if req_buf.windows(4).any(|w| w == b"\r\n\r\n") {
                        break;
                    }
                }
                if stream
                    .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                    .await
                    .is_err()
                {
                    return;
                }
                // 持续保持隧道并回声，模拟浏览器 HTTP/2 / WebSocket 长连接
                let mut echo_buf = [0u8; 256];
                while let Ok(n) = stream.read(&mut echo_buf).await {
                    if n == 0 {
                        break;
                    }
                    if stream.write_all(&echo_buf[..n]).await.is_err() {
                        break;
                    }
                }
            });
        }
    });

    (port, handle)
}

/// 通过指定本地 HTTP 代理端口建立 CONNECT 长连接，返回已握手的流
async fn open_http_connect_tunnel(proxy_port: u16, target_host: &str) -> TokioTcpStream {
    let mut stream = TokioTcpStream::connect(("127.0.0.1", proxy_port))
        .await
        .expect("连接本地代理监听端口失败");
    let req = format!(
        "CONNECT {}:443 HTTP/1.1\r\nHost: {}:443\r\n\r\n",
        target_host, target_host
    );
    stream.write_all(req.as_bytes()).await.unwrap();

    let mut resp_buf = Vec::new();
    let mut chunk = [0u8; 256];
    loop {
        let n = tokio::time::timeout(Duration::from_secs(3), stream.read(&mut chunk))
            .await
            .expect("等待 CONNECT 握手超时")
            .expect("读取 CONNECT 响应失败");
        assert!(n > 0, "CONNECT 握手意外断开");
        resp_buf.extend_from_slice(&chunk[..n]);
        if resp_buf.windows(4).any(|w| w == b"\r\n\r\n") {
            break;
        }
    }
    let resp_str = String::from_utf8_lossy(&resp_buf);
    assert!(
        resp_str.contains("200"),
        "期望 CONNECT 200 响应，实际收到：{}",
        resp_str
    );
    stream
}

fn make_http_node(name: &str, port: u16) -> ProxyNode {
    ProxyNode {
        name: name.to_string(),
        protocol: "http".to_string(),
        server: "127.0.0.1".to_string(),
        port,
        subscription_id: "test-sub".to_string(),
        raw_config: json!({
            "name": name,
            "type": "http",
            "server": "127.0.0.1",
            "port": port
        }),
        delay_ms: None,
        delay_status: DelayStatus::Untested,
    }
}

/// 端到端集成测试：验证真实 mihomo 内核在跟随系统路由（无物理网卡绑定）下仍可加载内置加密 DNS，
/// 且切换目标端口节点并定向清理该端口连接后，仅目标端口旧长连接立刻断开，其他端口连接保持存活。
#[tokio::test]
async fn test_real_mihomo_close_only_target_port_connections_on_switch() {
    let Some(mihomo_bin) = find_test_mihomo() else {
        eprintln!("未检测到本机 mihomo，跳过真实内核集成测试");
        return;
    };

    let (upstream_a, upstream_a_handle) = spawn_mock_http_upstream().await;
    let (upstream_b, upstream_b_handle) = spawn_mock_http_upstream().await;

    let ctrl_port = find_free_local_port().unwrap();
    let p1 = find_free_local_port().unwrap();
    let p2 = find_free_local_port().unwrap();
    let ctrl_addr = format!("127.0.0.1:{}", ctrl_port);
    let secret = "integration-conn-reset-secret";

    let tmp_dir = std::env::temp_dir().join(format!("qrproxy-it-conn-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_dir);
    std::fs::create_dir_all(&tmp_dir).unwrap();
    let yaml_path = tmp_dir.join("runtime.yaml");

    let settings = AppSettings {
        // 显式使用跟随系统路由模式，验证无网卡后缀的内置加密 DoH 配置可正常启动真实 mihomo 内核
        outbound_interface: None,
        ..Default::default()
    };

    let cfg = AppConfig {
        nodes: vec![
            make_http_node("上游节点 A", upstream_a),
            make_http_node("上游节点 B", upstream_b),
        ],
        subscriptions: vec![],
        settings,
        ports: vec![
            PortMapping {
                id: "p1".into(),
                port: p1,
                name: "待切节点端口".into(),
                enabled: true,
                mode: PortMode::Fixed,
                node_name: Some("上游节点 A".into()),
                region_filter: None,
                chain_hops: vec![],
                allow_lan: false,
                auth_enabled: false,
                username: None,
                password: None,
            },
            PortMapping {
                id: "p2".into(),
                port: p2,
                name: "保持存活端口".into(),
                enabled: true,
                mode: PortMode::Fixed,
                node_name: Some("上游节点 A".into()),
                region_filter: None,
                chain_hops: vec![],
                allow_lan: false,
                auth_enabled: false,
                username: None,
                password: None,
            },
        ],
    };

    let gen = generate_runtime_yaml(&cfg, &ctrl_addr, secret).unwrap();
    assert!(gen.yaml.contains("\ndns:"));
    assert!(gen.yaml.contains("https://1.1.1.1/dns-query"));
    std::fs::write(&yaml_path, &gen.yaml).unwrap();

    let mut child = Command::new(&mihomo_bin)
        .arg("-d")
        .arg(&tmp_dir)
        .arg("-f")
        .arg(&yaml_path)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .expect("启动 mihomo 失败");

    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(3))
        .build()
        .unwrap();

    let mut ready = false;
    for _ in 0..40 {
        if let Ok(resp) = client
            .get(format!("http://{}/version", ctrl_addr))
            .bearer_auth(secret)
            .send()
            .await
        {
            if resp.status().is_success() {
                ready = true;
                break;
            }
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!(ready, "mihomo 控制接口未在预期时间内就绪");

    // 1. 分别在 p1 和 p2 建立持久长连接，并确认都能正常通信
    let mut conn_p1 = open_http_connect_tunnel(p1, "keepalive-a.example.com").await;
    let mut conn_p2 = open_http_connect_tunnel(p2, "keepalive-b.example.com").await;

    conn_p1.write_all(b"hello-p1").await.unwrap();
    let mut buf1 = [0u8; 8];
    conn_p1.read_exact(&mut buf1).await.unwrap();
    assert_eq!(&buf1, b"hello-p1");

    conn_p2.write_all(b"hello-p2").await.unwrap();
    let mut buf2 = [0u8; 8];
    conn_p2.read_exact(&mut buf2).await.unwrap();
    assert_eq!(&buf2, b"hello-p2");

    // 2. 切换 p1 节点至「上游节点 B」，并按 p1 精准筛选与关闭旧长连接
    let grp1 = group_name_for_port(p1);
    let encoded_grp1 = utf8_percent_encode(&grp1, NON_ALPHANUMERIC).to_string();
    let switch_resp = client
        .put(format!("http://{}/proxies/{}", ctrl_addr, encoded_grp1))
        .bearer_auth(secret)
        .json(&json!({ "name": "上游节点 B" }))
        .send()
        .await
        .unwrap();
    assert!(switch_resp.status().is_success(), "热切换 p1 失败");

    let conns_before: JsonValue = client
        .get(format!("http://{}/connections", ctrl_addr))
        .bearer_auth(secret)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();

    let p1_ids = extract_connection_ids_for_ports(&conns_before, &[p1]);
    let p2_ids = extract_connection_ids_for_ports(&conns_before, &[p2]);
    assert_eq!(p1_ids.len(), 1, "应精确查到 p1 的 1 条活跃连接");
    assert_eq!(p2_ids.len(), 1, "应精确查到 p2 的 1 条活跃连接");

    for id in &p1_ids {
        let encoded_id = utf8_percent_encode(id, PATH_SEGMENT_SET).to_string();
        let del_resp = client
            .delete(format!("http://{}/connections/{}", ctrl_addr, encoded_id))
            .bearer_auth(secret)
            .send()
            .await
            .unwrap();
        assert!(del_resp.status().is_success(), "断开 p1 旧连接失败");
    }

    // 3. 验证 p1 的旧长连接已立刻断开（读返回 EOF 或连接重置）
    let mut eof_buf = [0u8; 16];
    let p1_read = tokio::time::timeout(Duration::from_secs(2), conn_p1.read(&mut eof_buf))
        .await
        .expect("p1 旧连接未在预期时间内断开");
    assert!(
        matches!(p1_read, Ok(0) | Err(_)),
        "p1 旧连接应已断开，但读取到了数据：{:?}",
        p1_read
    );

    // 4. 验证 p2 的长连接完全不受影响，仍可继续收发数据
    conn_p2.write_all(b"still-ok").await.unwrap();
    let mut buf2_after = [0u8; 8];
    tokio::time::timeout(Duration::from_secs(2), conn_p2.read_exact(&mut buf2_after))
        .await
        .expect("p2 连接被误断或超时")
        .expect("p2 读取失败");
    assert_eq!(&buf2_after, b"still-ok");

    let conns_after: JsonValue = client
        .get(format!("http://{}/connections", ctrl_addr))
        .bearer_auth(secret)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        extract_connection_ids_for_ports(&conns_after, &[p1]).is_empty(),
        "p1 活跃连接应已清零"
    );
    assert_eq!(
        extract_connection_ids_for_ports(&conns_after, &[p2]).len(),
        1,
        "p2 活跃连接应保持存活"
    );

    drop(conn_p1);
    drop(conn_p2);
    let _ = child.kill().await;
    let _ = child.wait().await;
    upstream_a_handle.abort();
    upstream_b_handle.abort();
    let _ = std::fs::remove_dir_all(&tmp_dir);
}
