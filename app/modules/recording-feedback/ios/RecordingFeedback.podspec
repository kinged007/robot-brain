Pod::Spec.new do |s|
  s.name           = 'RecordingFeedback'
  s.version        = '1.0.0'
  s.summary        = 'Haptics and system sounds while the microphone records'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'robot-brain'
  s.homepage       = 'https://example.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
end
