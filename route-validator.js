// route-validator.js - Check your route files for syntax issues
const fs = require('fs');
const path = require('path');

console.log('🔍 Validating route files for common issues...\n');

const routeFiles = [
  './routes/minimal-test.js',
  './routes/schools.js',
  './routes/users.js',
  './routes/classes.js',
  './routes/subjects.js',
  './routes/timetable.js',
  './routes/attendance.js',
  './routes/grades.js',
  './routes/fees.js',
  './routes/communication.js',
  './routes/calendar.js',
  './routes/library.js',
  './routes/exam.js'
];

function validateRouteFile(filePath) {
  console.log(`\n📁 Checking: ${filePath}`);
  
  if (!fs.existsSync(filePath)) {
    console.log('   ⚠️  File not found');
    return;
  }

  try {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');
    let issues = [];

    lines.forEach((line, index) => {
      const lineNum = index + 1;
      const trimmedLine = line.trim();

      // Check for common route parameter issues
      if (trimmedLine.includes('router.') || trimmedLine.includes('app.')) {
        // Check for malformed parameters
        if (trimmedLine.match(/:[^a-zA-Z]/)) {
          issues.push(`Line ${lineNum}: Malformed parameter - ${trimmedLine}`);
        }
        
        // Check for incomplete parameters
        if (trimmedLine.includes(':)') || trimmedLine.includes(':,') || trimmedLine.includes(':/')) {
          issues.push(`Line ${lineNum}: Incomplete parameter - ${trimmedLine}`);
        }
        
        // Check for double colons
        if (trimmedLine.includes('::')) {
          issues.push(`Line ${lineNum}: Double colon found - ${trimmedLine}`);
        }
        
        // Check for empty parameter names
        if (trimmedLine.match(/:['"`]\s*['"`]/)) {
          issues.push(`Line ${lineNum}: Empty parameter name - ${trimmedLine}`);
        }

        // Check for trailing slash after parameter
        if (trimmedLine.match(/:\w+\/['"`]\s*[,)]/)) {
          issues.push(`Line ${lineNum}: Trailing slash after parameter - ${trimmedLine}`);
        }
      }
    });

    if (issues.length === 0) {
      console.log('   ✅ No syntax issues found');
    } else {
      console.log('   ❌ Issues found:');
      issues.forEach(issue => console.log(`      ${issue}`));
    }

    // Try to require the file
    try {
      delete require.cache[require.resolve(filePath)];
      require(filePath);
      console.log('   ✅ File loads successfully');
    } catch (error) {
      console.log('   ❌ File loading error:', error.message);
      if (error.message.includes('Missing parameter name')) {
        console.log('   🎯 THIS IS THE PROBLEMATIC FILE!');
        console.log('   🔧 Look for malformed route parameters like:');
        console.log('      - router.get("/:") ');
        console.log('      - router.get("/path/:")');
        console.log('      - router.get("/path/:id/")');
      }
    }

  } catch (error) {
    console.log('   ❌ Error reading file:', error.message);
  }
}

// Check each route file
routeFiles.forEach(validateRouteFile);

console.log('\n🏁 Validation complete!');
console.log('💡 To fix issues:');
console.log('   1. Look at the file marked as problematic');
console.log('   2. Check route definitions for malformed parameters');
console.log('   3. Ensure all parameters have proper names like /:id not /:');
console.log('   4. Remove trailing slashes after parameters if any');