// Windows 发布构建下隐藏附加的控制台黑框
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    qrproxy_lib::run()
}
