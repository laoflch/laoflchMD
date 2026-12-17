#!/bin/bash
# AppImage 启动器
# 1) Debian 13 自带 fuse3，没有 libfuse.so.2，AppImage 直接运行会报
#    "dlopen(): error loading libfuse.so.2"，这里改为解包到本目录后跑 AppRun；
# 2) VM 里 Chromium GPU 进程会 "launch failed: error_code=1002" 并 FATAL，
#    加 --disable-gpu 走软件渲染。
cd "$(dirname "$0")" || exit 1
APPIMAGE=$(ls -1t release/*.AppImage 2>/dev/null | head -1)
[ -n "$APPIMAGE" ] || { echo "找不到 release/*.AppImage" >&2; exit 1; }
if [ ! -d squashfs-root ] || [ "$APPIMAGE" -nt squashfs-root ]; then
  rm -rf squashfs-root
  "$APPIMAGE" --appimage-extract >/dev/null 2>&1 || exit 1
fi
exec ./squashfs-root/AppRun --no-sandbox --disable-gpu "$@"
