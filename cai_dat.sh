#!/bin/bash
# Mở đầu bộ cài cho Mac / Linux: chỉ lo có "một Python nào đó" để chạy cai_dat.py (phần tự kiểm tra, đề xuất và cài nằm trong cai_dat.py).
#   ./cai_dat.sh --kiem-tra       chỉ kiểm tra và in kế hoạch
#   ./cai_dat.sh --cai [--yes]    cài phần còn thiếu
cd "$(dirname "$0")"
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
if [ -x .venv/bin/python ]; then exec .venv/bin/python cai_dat.py "$@"; fi
if command -v uv >/dev/null 2>&1; then exec uv run --no-project --python 3.12 cai_dat.py "$@"; fi
for p in python3 python; do
  if command -v $p >/dev/null 2>&1 && $p -c 'import sys; sys.exit(0 if sys.version_info >= (3, 8) else 1)' 2>/dev/null; then exec $p cai_dat.py "$@"; fi
done
echo "Máy chưa có Python lẫn 'uv'."
echo "Cỗ máy sẽ cài 'uv' (trình quản lý Python, khoảng 20 MB, không cần quyền quản trị) rồi nhờ nó tự tải Python 3.12."
if [ "$1" = "--kiem-tra" ]; then echo "Để cài, chạy:  ./cai_dat.sh --cai"; exit 2; fi
if [ "$2" != "--yes" ] && [ "$1" != "--yes" ]; then read -r -p "Bạn đồng ý cài 'uv' không? (g = đồng ý): " a; [ "$a" = "g" ] || { echo "Đã huỷ."; exit 2; }; fi
curl -LsSf https://astral.sh/uv/install.sh | sh
export PATH="$HOME/.local/bin:$HOME/.cargo/bin:$PATH"
exec uv run --no-project --python 3.12 cai_dat.py "$@"
