#!/usr/bin/env bash
set -euo pipefail
npm install
npm run build
npx cap sync ios
xcodebuild -workspace ios/App/App.xcworkspace -scheme App -configuration Release \
  -archivePath build/Vertex.xcarchive -allowProvisioningUpdates archive
xcodebuild -exportArchive -archivePath build/Vertex.xcarchive \
  -exportPath build -exportOptionsPlist ios/ExportOptions.plist
mv -f build/App.ipa build/Vertex.ipa
echo "build/Vertex.ipa pronto."
