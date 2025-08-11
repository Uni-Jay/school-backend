const fs = require('fs');
const path = require('path');

// Folder containing all your route files
const ROUTES_DIR = path.join(__dirname, 'routes');

function scanFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  lines.forEach((line, index) => {
    if (line.includes('/:') && !/\/:[a-zA-Z0-9_]+/.test(line)) {
      console.log(`❌ Possible invalid route in ${filePath}:${index + 1}`);
      console.log(`   ${line.trim()}`);
    }
  });
}

function scanFolder(folder) {
  fs.readdirSync(folder).forEach(file => {
    const fullPath = path.join(folder, file);
    if (fs.statSync(fullPath).isDirectory()) {
      scanFolder(fullPath);
    } else if (fullPath.endsWith('.js')) {
      scanFile(fullPath);
    }
  });
}

console.log('🔍 Scanning for invalid "/:" routes...');
scanFolder(ROUTES_DIR);
