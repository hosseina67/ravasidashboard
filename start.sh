
#!/bin/bash

# رنگ‌ها برای نمایش بهتر در ترمینال PuTTY
GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

echo -e "${CYAN}==========================================${NC}"
echo -e "${CYAN}    SMART DASHBOARD LINUX INSTALLER       ${NC}"
echo -e "${CYAN}==========================================${NC}"

# ۱. چک کردن Node.js
if ! command -v node &> /dev/null
then
    echo -e "${RED}[!] Node.js یافت نشد. نصب با دستورات زیر پیشنهاد می‌شود:${NC}"
    echo "curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
    echo "sudo apt-get install -y nodejs"
    exit 1
fi

# ۲. نصب پکیج‌ها
echo -e "${GREEN}[1/4] Installing dependencies...${NC}"
npm install

# ۳. بیلد پروژه (تبدیل کدها به فایل قابل اجرا)
echo -e "${GREEN}[2/4] Building for production...${NC}"
npm run build

# ۴. نصب و تنظیم PM2 (برای اینکه با بستن PuTTY برنامه قطع نشود)
if ! command -v pm2 &> /dev/null
then
    echo -e "${YELLOW}[*] Installing PM2 globally...${NC}"
    sudo npm install -g pm2
fi

# ۵. تنظیم پورت و اجرا
# پورت ۸۰۰۰ برای فلاسک شما رزرو است، اینجا ۳۰۰۰ استفاده می‌شود
export PORT=3000

echo -e "${GREEN}[3/4] Starting Server with PM2...${NC}"
pm2 delete smart-dashboard 2>/dev/null
PORT=$PORT pm2 start server.js --name "smart-dashboard"
pm2 save

echo -e "${CYAN}==========================================${NC}"
echo -e "${GREEN}✅ عملیات با موفقیت انجام شد!${NC}"
echo -e "آدرس دسترسی: ${YELLOW}http://SERVER_IP:$PORT${NC}"
echo -e "مشاهده وضعیت: ${CYAN}pm2 status${NC}"
echo -e "مشاهده خطاها: ${CYAN}pm2 logs smart-dashboard${NC}"
echo -e "${CYAN}==========================================${NC}"
