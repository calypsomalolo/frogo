# Frog OS - Capacitor iOS Wrapper

The exportable native iOS package has been prepared under `/app/capacitor-ios/`.

Taskade's sandbox could not create script and TypeScript files at the workspace
root, so the complete Capacitor wrapper lives inside the app repository at
`app/capacitor-ios/`. It remains a separate, exportable package and is not
compiled into the web application build.

See [app/capacitor-ios/README.md](/app/capacitor-ios/README.md) for the full
Xcode build, TestFlight and App Store distribution guide.
