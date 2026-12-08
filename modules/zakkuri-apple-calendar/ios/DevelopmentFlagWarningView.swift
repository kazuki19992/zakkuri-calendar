import ExpoModulesCore
import UIKit

struct DevelopmentFlagWarningAppearance: Record {
  @Field var text: String = ""
  @Field var fillColor: UIColor = .clear
  @Field var textColor: UIColor = .clear
  @Field var fontSize: Double = 12
  @Field var cornerRadius: Double = 0
  @Field var horizontalPadding: Double = 0
  @Field var verticalPadding: Double = 0
}

final class DevelopmentFlagWarningView: ExpoView {
  private var overlayWindow: UIWindow?
  private var appearance = DevelopmentFlagWarningAppearance()

  func setAppearance(_ appearance: DevelopmentFlagWarningAppearance) {
    self.appearance = appearance
    updateOverlay()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    updateOverlay()
  }

  private func updateOverlay() {
    guard let scene = window?.windowScene, !appearance.text.isEmpty else {
      overlayWindow?.isHidden = true
      overlayWindow = nil
      return
    }

    // ナビゲーションやシートのウインドウより前面へ重ねる。キーボードやタップの入力先は変えない。
    if let overlayWindow, overlayWindow.windowScene !== scene {
      overlayWindow.isHidden = true
      self.overlayWindow = nil
    }
    let overlay = overlayWindow ?? UIWindow(windowScene: scene)
    overlay.windowLevel = UIWindow.Level(rawValue: UIWindow.Level.normal.rawValue + 1)
    overlay.isUserInteractionEnabled = false
    let controller = UIViewController()
    controller.view.backgroundColor = .clear
    overlay.rootViewController = controller

    let badge = UIView()
    badge.translatesAutoresizingMaskIntoConstraints = false
    badge.backgroundColor = appearance.fillColor
    badge.layer.cornerRadius = appearance.cornerRadius
    badge.layer.maskedCorners = [.layerMinXMaxYCorner, .layerMaxXMaxYCorner]
    controller.view.addSubview(badge)

    let label = UILabel()
    label.translatesAutoresizingMaskIntoConstraints = false
    label.text = appearance.text
    label.textColor = appearance.textColor
    label.textAlignment = .center
    label.numberOfLines = 0
    label.font = UIFontMetrics(forTextStyle: .caption1).scaledFont(
      for: .systemFont(ofSize: appearance.fontSize, weight: .semibold)
    )
    label.adjustsFontForContentSizeCategory = true
    badge.addSubview(label)

    let safeArea = controller.view.safeAreaLayoutGuide
    // セーフエリアの境界に重ねて、直下のナビゲーション見出しを隠さない。
    let alignToStatusBar = badge.centerYAnchor.constraint(equalTo: safeArea.topAnchor)
    alignToStatusBar.priority = .defaultLow
    NSLayoutConstraint.activate([
      alignToStatusBar,
      badge.topAnchor.constraint(greaterThanOrEqualTo: controller.view.topAnchor),
      badge.centerXAnchor.constraint(equalTo: safeArea.centerXAnchor),
      badge.leadingAnchor.constraint(greaterThanOrEqualTo: safeArea.leadingAnchor),
      badge.trailingAnchor.constraint(lessThanOrEqualTo: safeArea.trailingAnchor),
      label.leadingAnchor.constraint(equalTo: badge.leadingAnchor, constant: appearance.horizontalPadding),
      label.trailingAnchor.constraint(equalTo: badge.trailingAnchor, constant: -appearance.horizontalPadding),
      label.topAnchor.constraint(equalTo: badge.topAnchor, constant: appearance.verticalPadding),
      label.bottomAnchor.constraint(equalTo: badge.bottomAnchor, constant: -appearance.verticalPadding),
    ])
    overlay.isHidden = false
    overlayWindow = overlay
  }
}
