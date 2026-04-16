const { exec } = require('child_process');
const os = require('os');

/**
 * Returns a list of all drives, filtered to USB/removable devices.
 */
async function detectUSBDrives(retries = 2) {
  for (let i = 0; i <= retries; i++) {
    try {
      const drivelist = require('drivelist');
      const drives = await drivelist.list();
      return drives.filter(d => d.isUSB || d.isRemovable);
    } catch (err) {
      if (i === retries) {
        console.warn('[USB Detector] drivelist failed after retries, using fallback.');
        return await fallbackDetect();
      }
      await new Promise(r => setTimeout(r, 500)); // Wait before retry
    }
  }
}

function fallbackDetect() {
  return new Promise((resolve) => {
    const platform = os.platform();

    if (platform === 'win32') {
      exec('wmic logicaldisk where drivetype=2 get DeviceID,VolumeName,Size,FreeSpace /format:csv', (err, stdout) => {
        if (err) return resolve([]);
        const lines = stdout.trim().split('\n').slice(2);
        const drives = lines
          .filter(l => l.trim())
          .map(line => {
            const [, deviceId, freeSpace, size, volumeName] = line.split(',');
            if (!deviceId) return null;
            return {
              description: volumeName?.trim() || 'USB Drive',
              mountpoints: [{ path: deviceId.trim() + '\\' }],
              size: parseInt(size) || 0,
              isUSB: true,
              isRemovable: true
            };
          })
          .filter(Boolean);
        resolve(drives);
      });
    } else if (platform === 'linux') {
      exec("lsblk -o NAME,MOUNTPOINT,SIZE,TYPE,HOTPLUG -J", (err, stdout) => {
        if (err) return resolve([]);
        try {
          const data = JSON.parse(stdout);
          const drives = [];
          for (const device of data.blockdevices || []) {
            if (device.hotplug === '1' || device.hotplug === true) {
              const mps = (device.children || [])
                .filter(c => c.mountpoint)
                .map(c => ({ path: c.mountpoint }));
              if (mps.length) {
                drives.push({
                  description: device.name,
                  mountpoints: mps,
                  size: 0,
                  isUSB: true,
                  isRemovable: true
                });
              }
            }
          }
          resolve(drives);
        } catch (_) { resolve([]); }
      });
    } else if (platform === 'darwin') {
      exec("diskutil list -plist external", (err, stdout) => {
        if (err) return resolve([]);
        // simplified: return empty, drivelist handles macOS well
        resolve([]);
      });
    } else {
      resolve([]);
    }
  });
}

module.exports = { detectUSBDrives };
