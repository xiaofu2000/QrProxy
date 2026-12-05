# 方向确认

日期：2026-12-04

## 展示了什么
- 主推三个：B 跳线盘、E :q、F 分水
- 备选三个：A qr 连字、C 穿环、D 回
- 六格缩略图：`design-demos/thumbs.html`
- 画布：https://claude.ai/artifact/NJ7wnVYEor2WyaizAad2ga
- 方向卡：`design-demos/directions.md`

## 用户的选择（原话）
> 用 E :q

## 定稿后做了什么
- 机身从超椭圆换成 macOS 标准的连续圆角矩形（824×824，圆角 185.4），字形整体右移 16 以居中
- 定稿源文件：`src-tauri/app-icon.svg`（与 `design-demos/logo/e-colon-q.svg` 相同）
- 用 `npx tauri icon src-tauri/app-icon.svg -o src-tauri/icons` 生成全套尺寸；生成器顺带产出的 `android/`、`ios/` 目录已删除（项目只有桌面端）
- 应用顶栏里的小标识（`src/components/HeaderBar.tsx`）同步换成同一个图形
