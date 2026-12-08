# fastlane configuration

If you choose to use fastlane for automated TestFlight/App Store uploads,
create these files in this directory:

## Appfile

```ruby
app_identifier("com.bossfrogoperations.frogos")
apple_id("your-apple-id@example.com")
itc_team_id("YOUR_ITC_TEAM_ID")
team_id("YOUR_TEAM_ID")
```

## Fastfile

```ruby
default_platform(:ios)

platform :ios do
  desc "Build and upload to TestFlight"
  lane :beta do
    setup_ci if ENV['CI']
    sync_code_signing(type: "appstore")
    build_app(
      workspace: "ios/App/App.xcworkspace",
      scheme: "App",
      export_method: "app-store-connect"
    )
    upload_to_testflight(
      skip_waiting_for_build_processing: true
    )
  end

  desc "Build and upload to App Store Connect"
  lane :release do
    setup_ci if ENV['CI']
    sync_code_signing(type: "appstore")
    build_app(
      workspace: "ios/App/App.xcworkspace",
      scheme: "App",
      export_method: "app-store-connect"
    )
    upload_to_app_store(
      force: true,
      skip_metadata: false,
      skip_screenshots: false,
      submit_for_review: false
    )
  end
end
```

## Matchfile (recommended)

```ruby
git_url("https://github.com/your-org/frogos-match-certs.git")
storage_mode("git")
type("appstore")
app_identifier(["com.bossfrogoperations.frogos"])
username("your-apple-id@example.com")
```

See [fastlane docs](https://docs.fastlane.tools/) for details.
