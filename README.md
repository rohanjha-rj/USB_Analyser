# USB Dead Drop Analyzer

**USB Dead Drop Analyzer** is a professional-grade cybersecurity tool built with Electron and Node.js, designed to detect and analyze malicious activity on USB storage devices. It provides real-time monitoring, deep file scanning, and comprehensive reporting to help security professionals identify threats hidden in USB dead drops.

## Features

- **Real-Time USB Monitoring**: Detects USB insertion and removal events instantly.
- **Deep File Scanning**: Scans files for malicious signatures, hidden content, and suspicious metadata.
- **File Type Analysis**: Automatically identifies and categorizes files by type (Documents, Images, Executables, etc.).
- **Threat Detection**: Detects hidden files, zero-byte files, and files with suspicious names.
- **Comprehensive Reporting**: Generates detailed PDF reports with timestamps, file details, and threat analysis.
- **Secure Data Handling**: Ensures all operations are performed securely with proper error handling.

## Tech Stack

- **Frontend**: HTML, CSS, JavaScript
- **Framework**: Electron
- **Backend**: Node.js
- **Libraries**:
  - `drivelist`: For USB drive detection
  - `mime-types`: For file type identification
  - `chokidar`: For file system monitoring

## Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/rohanjha-rj/USB_Analyser.git
   cd USB_Analyser
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

## Usage

### Development Mode

To run the application in development mode with hot-reload:

```bash
npm run dev
```

### Production Mode

To run the application in production mode:

```bash
npm start
```

## Project Structure

```
USB_Analyser/
├── main.js             # Electron main process
├── renderer.js         # Electron renderer process
├── package.json        # Project configuration
├── index.html          # Main UI
├── styles.css          # Styles
└── assets/             # Images and icons
```

## License

MIT