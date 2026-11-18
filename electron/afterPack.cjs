const path = require('path');
const { execSync } = require('child_process');
const fs = require('fs');

exports.default = async function (context) {
  const appOutDir = context.appOutDir;
  const exePath = path.join(appOutDir, `${context.packager.appInfo.productFilename}.exe`);
  const iconPath = path.resolve(__dirname, '../build-resources/icon.ico');
  const rceditPath = path.resolve(__dirname, '../build-resources/rcedit-x64.exe');

  console.log(`[afterPack] Injecting authentic RSP MediBill icon into: ${exePath}`);
  if (fs.existsSync(exePath) && fs.existsSync(rceditPath) && fs.existsSync(iconPath)) {
    try {
      execSync(`"${rceditPath}" "${exePath}" --set-icon "${iconPath}"`, { stdio: 'inherit' });
      console.log(`[afterPack] ✅ Successfully embedded RSP MediBill logo into ${path.basename(exePath)}!`);
    } catch (err) {
      console.error(`[afterPack] ❌ Failed to update icon with rcedit: ${err.message}`);
    }
  } else {
    console.warn(`[afterPack] Missing files for icon injection: exe=${fs.existsSync(exePath)}, rcedit=${fs.existsSync(rceditPath)}, icon=${fs.existsSync(iconPath)}`);
  }
};
