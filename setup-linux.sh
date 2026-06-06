
#!/bin/bash

# رنگ‌ها برای زیبایی خروجی
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

echo -e "${BLUE}=========================================="
echo -e "   Smart Utility Setup for Linux (VPS)    "
echo -e "==========================================${NC}"

# ۱. نصب متعلقات
echo -e "${GREEN}[1/4] Installing dependencies...${NC}"
npm install

# ۲. بیلد کردن پروژه
echo -e "${GREEN}[2/4] Building React application...${NC}"
npm run build

# ۳. نصب PM2 (اگر نصب نباشد)
if ! command -v pm2 &> /dev/null
then
    echo -e "${GREEN}[3/4] Installing PM2 globally...${NC}"
    sudo npm install -g pm2
else
    echo -e "${GREEN}[3/4] PM2 is already installed.${NC}"
fi

# ۴. اجرا روی پورت دلخواه (مثلاً 3000)
# اگر می‌خواهید پورت را عوض کنید، عدد 3000 را در خط زیر تغییر دهید
export PORT=3000

echo -e "${GREEN}[4/4] Starting the application with PM2...${NC}"
pm2 delete smart-app 2>/dev/null
PORT=$PORT pm2 start server.js --name "smart-app"

# ذخیره برای اجرای خودکار بعد از ریبوت سرور
pm2 save

echo -e "${BLUE}=========================================="
echo -e "✅ DONE! Your app is running on port $PORT"
echo -e "Check status with: pm2 status"
echo -e "Check logs with: pm2 logs smart-app"
echo -e "==========================================${NC}"
