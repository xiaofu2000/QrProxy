use std::fs;
use std::path::{Path, PathBuf};

use crate::models::AppConfig;

/// 负责应用配置与内核运行时文件的本地持久化存储
#[derive(Debug, Clone)]
pub struct StorageManager {
    /// 应用数据根目录
    data_dir: PathBuf,
    /// 应用主配置文件路径（config.json）
    config_path: PathBuf,
    /// mihomo 运行时工作目录
    mihomo_dir: PathBuf,
    /// mihomo 运行时配置文件路径（runtime.yaml）
    runtime_yaml_path: PathBuf,
}

impl StorageManager {
    /// 初始化存储目录并确保子目录存在
    pub fn new(data_dir: PathBuf) -> Result<Self, String> {
        let mihomo_dir = data_dir.join("mihomo");
        fs::create_dir_all(&mihomo_dir)
            .map_err(|e| format!("创建应用数据目录失败（{}）：{}", mihomo_dir.display(), e))?;

        let config_path = data_dir.join("config.json");
        let runtime_yaml_path = mihomo_dir.join("runtime.yaml");

        Ok(Self {
            data_dir,
            config_path,
            mihomo_dir,
            runtime_yaml_path,
        })
    }

    /// 返回应用数据根目录
    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    /// 返回 mihomo 运行时目录
    pub fn mihomo_dir(&self) -> &Path {
        &self.mihomo_dir
    }

    /// 返回 mihomo 运行时 YAML 配置路径
    pub fn runtime_yaml_path(&self) -> &Path {
        &self.runtime_yaml_path
    }

    /// 读取持久化配置；若配置文件尚不存在则返回默认空配置
    pub fn load_config(&self) -> Result<AppConfig, String> {
        if !self.config_path.exists() {
            return Ok(AppConfig::default());
        }

        let content = fs::read_to_string(&self.config_path)
            .map_err(|e| format!("读取配置文件失败：{}", e))?;

        serde_json::from_str::<AppConfig>(&content)
            .map_err(|e| format!("解析配置文件 config.json 失败：{}", e))
    }

    /// 原子化写入配置文件（先写临时文件再重命名，避免异常断电导致配置损坏）
    pub fn save_config(&self, config: &AppConfig) -> Result<(), String> {
        let serialized = serde_json::to_string_pretty(config)
            .map_err(|e| format!("序列化应用配置失败：{}", e))?;
        let tmp_path = self.data_dir.join("config.json.tmp");
        fs::write(&tmp_path, serialized)
            .map_err(|e| format!("写入临时配置文件失败：{}", e))?;
        fs::rename(&tmp_path, &self.config_path)
            .map_err(|e| format!("替换配置文件失败：{}", e))?;
        Ok(())
    }

    /// 原子化写入 mihomo 运行时 YAML 配置
    pub fn save_runtime_yaml(&self, yaml_content: &str) -> Result<PathBuf, String> {
        let tmp_path = self.mihomo_dir.join("runtime.yaml.tmp");
        fs::write(&tmp_path, yaml_content)
            .map_err(|e| format!("写入临时内核配置失败：{}", e))?;
        fs::rename(&tmp_path, &self.runtime_yaml_path)
            .map_err(|e| format!("替换内核配置文件失败：{}", e))?;
        Ok(self.runtime_yaml_path.clone())
    }
}
