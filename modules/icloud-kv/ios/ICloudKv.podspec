Pod::Spec.new do |s|
  s.name           = 'ICloudKv'
  s.version        = '1.0.0'
  s.summary        = 'iCloud key-value storage for Sharp Years progress sync'
  s.description    = 'Small Expo module around NSUbiquitousKeyValueStore'
  s.author         = 'GNR Innovations LLC'
  s.homepage       = 'https://sharpyearsapp.com'
  s.platforms      = {
    :ios => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
