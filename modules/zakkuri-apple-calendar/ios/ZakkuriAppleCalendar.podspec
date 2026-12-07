Pod::Spec.new do |s|
  s.name           = 'ZakkuriAppleCalendar'
  s.version        = '1.0.0'
  s.summary        = 'EventKit and StoreKit bridge for Zakkuri Calendar'
  s.description    = s.summary
  s.license        = { :type => 'MIT' }
  s.author         = 'Zakkuri Calendar'
  s.homepage       = 'https://github.com/kazuki19992/zakkuri-calendar'
  s.source         = { :git => s.homepage + '.git' }
  s.platform       = :ios, '16.4'
  s.swift_version  = '6.0'
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'EventKit', 'StoreKit'
  s.source_files = '*.swift'
end
