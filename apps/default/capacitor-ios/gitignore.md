> **Rename this file to `.gitignore` after downloading, or run**
> **`scripts/create-export-package.sh` on a Mac to have it written for you.**
> The build sandbox does not allow extensionless filenames, so the file is
> shipped with a `.md` extension.

```gitignore
# macOS
.DS_Store
.AppleDouble
.LSOverride

# Xcode / iOS native project artifacts
ios/DerivedData/
ios/build/
ios/*.xcworkspace/xcuserdata/
ios/*.xcodeproj/xcuserdata/
ios/*.xcodeproj/project.xcworkspace/
ios/*.ipa
ios/*.dSYM.zip
ios/*.dSYM

# Capacitor generated native project (recreated by `npx cap add ios`)
# If you choose to commit the generated ios/ directory, remove this line.
ios/

# Web build output produced by the Taskade/Frog OS frontend build step
# This folder is recreated by the asset-sync script.
dist/

# Node
node_modules/
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.npm

# IDE
.idea/
.vscode/
*.swp
*.swo
*~

# Temporary / local test artifacts
*.tmp
*.log
coverage/

# Exported distribution archives (produced by create-export-package.sh)
*.zip
*.tar.gz

# Generated icon/splash intermediates
assets/generated/
```
