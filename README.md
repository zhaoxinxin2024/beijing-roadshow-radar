# 北京科技成果路演日历



## 本地预览

```bash
python3 -m http.server 8000
```

访问 `http://localhost:8000`。部署到 GitHub Pages 时，把仓库设置为公开，并在 Pages 设置中选择 GitHub Actions。

## 数据更新

`data/sources.json` 维护可访问来源，当前优先覆盖北京中科资源、中关村国际技术交易中心相关活动页、中科智汇工场、北京市科委中关村管委会、首都之窗和“一月一链”。自动任务已配置为每周三、周五 UTC 01:00（北京时间 09:00）运行。微信公众号暂不绕过权限抓取，需要获得授权后接入官方接口，或者使用页面的人工补充功能。Netlify 直接拖拽部署不会运行 GitHub Actions，若要启用定时更新，需要把仓库接入持续部署或配置 Netlify Scheduled Function。
