Pod::Spec.new do |s|
  s.name           = 'FaceLiveness'
  s.version        = '1.0.0'
  s.summary        = 'AWS Amplify Face Liveness for Vouch (Phase 15A)'
  s.license        = 'UNLICENSED'
  s.author         = 'Vouch'
  s.homepage       = 'https://vouch.app'
  s.platforms      = { :ios => '15.0' }
  s.source         = { :git => '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  # Pinned (owner-approved, Phase 15A): Amplify UI Face Liveness for iOS, an exact version.
  spm_dependency(s,
    url: 'https://github.com/aws-amplify/amplify-ui-swift-liveness',
    requirement: { kind: 'exactVersion', version: '1.6.0' },
    products: ['FaceLiveness'])
end
