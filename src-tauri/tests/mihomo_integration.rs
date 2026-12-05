use std::net::TcpStream;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;

use percent_encoding::{utf8_percent_encode, NON_ALPHANUMERIC};
use serde_json::{json, Value as JsonValue};
use tokio::process::Command;

use qrproxy_lib::config_gen::{
    chain_exit_proxy_name, generate_runtime_yaml, group_name_for_port, hop1_group_name_for_port,
};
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
