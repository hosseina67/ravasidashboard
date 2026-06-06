
#!/bin/bash

echo "=========================================="
echo "   Smart Utility Linux Deployment Script  "
echo "=========================================="

# Check for node
if ! command -v node &> /dev/null
then
    echo "Node.js could not be found. Please install it first."
    exit
fi

echo "[1/3] Installing dependencies..."
npm install

echo "[2/3] Building the production app..."
npm run build

echo "[3/3] Starting the server..."
echo "Application will be available on port 3000"
# Use pm2 if available, otherwise use node
if command -v pm2 &> /dev/null
then
    pm2 delete smart-utility 2>/dev/null
    pm2 start server.js --name smart-utility
    pm2 save
    echo "Started with PM2"
else
    npm start
fi
