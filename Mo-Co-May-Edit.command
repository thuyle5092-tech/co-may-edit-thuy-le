#!/bin/bash
# Bấm đúp file này để mở CỖ MÁY EDIT trong trình duyệt (Mac). Linux: chạy  ./Mo-Co-May-Edit.command
cd "$(dirname "$0")"
if [ ! -x .venv/bin/python ]; then
  echo "Cỗ máy chưa được cài. Đang chạy bộ cài tự kiểm tra…"
  ./cai_dat.sh --cai || exit $?
fi
exec .venv/bin/python mo_co_may.py
