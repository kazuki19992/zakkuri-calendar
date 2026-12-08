import EventKit
import ExpoModulesCore
import Foundation
import StoreKit

// EventKit の照会は calendarQueue、監視の開始と停止は Expo のモジュールライフサイクルで行う。
public final class ZakkuriAppleCalendarModule: Module, @unchecked Sendable {
  private let calendarQueue = DispatchQueue(label: "zakkuri.apple-calendar", qos: .userInitiated)
  private let calendar = AppleCalendarReader()
  private var calendarObserver: NSObjectProtocol?
  private var transactionUpdates: Task<Void, Never>?
  private var subscriptionUpdates: Task<Void, Never>?

  public func definition() -> ModuleDefinition {
    Name("ZakkuriAppleCalendar")
    Events("onCalendarChange", "onMembershipChange")

    View(DevelopmentFlagWarningView.self) {
      Prop("appearance") { (view, appearance: DevelopmentFlagWarningAppearance) in
        view.setAppearance(appearance)
      }
    }

    OnCreate { [self] in
      transactionUpdates = Task { [weak self] in
        for await update in Transaction.updates {
          self?.emit(event: "onMembershipChange")
          if case .verified(let transaction) = update, Self.isMembershipProduct(transaction.productType) {
            await transaction.finish()
          }
        }
      }
      subscriptionUpdates = Task { [weak self] in
        // 期限切れや猶予期間への移行では、新しい取引が発生しないことがある。
        for await _ in Product.SubscriptionInfo.Status.updates {
          self?.emit(event: "onMembershipChange")
        }
      }
    }

    OnStartObserving("onCalendarChange") { [self] in
      calendarObserver = NotificationCenter.default.addObserver(
        forName: .EKEventStoreChanged,
        object: nil,
        queue: nil
      ) { [weak self] _ in
        self?.emit(event: "onCalendarChange")
      }
    }

    OnStopObserving("onCalendarChange") {
      stopObservingCalendar()
    }

    OnDestroy {
      stopObservingCalendar()
      transactionUpdates?.cancel()
      subscriptionUpdates?.cancel()
    }

    AsyncFunction("getPermission") { AppleCalendarReader.permission() }

    AsyncFunction("requestPermission") { (promise: Promise) in
      calendar.requestPermission(promise)
    }.runOnQueue(calendarQueue)

    AsyncFunction("listCalendars") { calendar.listCalendars() }
      .runOnQueue(calendarQueue)

    AsyncFunction("listEvents") { (ids: [String], from: String, through: String) in
      try calendar.listEvents(ids, from: from, through: through)
    }.runOnQueue(calendarQueue)

    AsyncFunction("listProducts") { (ids: [String]) async throws -> [[String: Any]] in
      return try await Product.products(for: ids).compactMap { product in
        guard Self.isMembershipProduct(product.type) else { return nil }
        let period = product.subscription?.subscriptionPeriod.formatted(product.subscriptionPeriodFormatStyle)
        return [
          "id": product.id,
          "title": product.displayName,
          "price": product.displayPrice,
          "period": period as Any? ?? NSNull(),
        ]
      }
    }

    AsyncFunction("getMembership") { (ids: [String]) async -> Bool in
      let allowed = Set(ids)
      guard !allowed.isEmpty else { return false }

      // StoreKit は自動更新の請求猶予期間中の資格も返す。
      for await entitlement in Transaction.currentEntitlements {
        if case .verified(let transaction) = entitlement,
           allowed.contains(transaction.productID),
           Self.isMembershipProduct(transaction.productType),
           !transaction.isUpgraded,
           transaction.revocationDate == nil {
          return true
        }
      }
      return false
    }

    AsyncFunction("purchase") { (id: String) async throws -> String in
      guard let product = try await Product.products(for: [id]).first,
            Self.isMembershipProduct(product.type) else {
        throw Exception(name: "MembershipProductUnavailable", description: "購入できる商品が見つかりませんでした")
      }

      switch try await Self.purchase(product, appContext: appContext) {
      case .success(.verified(let transaction)):
        emit(event: "onMembershipChange")
        await transaction.finish()
        return "purchased"
      case .pending:
        return "pending"
      case .userCancelled:
        return "cancelled"
      default:
        throw Exception(name: "PurchaseUnverified", description: "購入を確認できませんでした")
      }
    }

    AsyncFunction("restore") { () async throws in
      try await AppStore.sync()
      emit(event: "onMembershipChange")
    }
  }

  private func stopObservingCalendar() {
    if let observer = calendarObserver {
      NotificationCenter.default.removeObserver(observer)
      calendarObserver = nil
    }
  }

  private static func isMembershipProduct(_ type: Product.ProductType) -> Bool {
    // 非更新型の契約期間は現在の資格から判断できないため、このアプリの会員資格には使わない。
    type == .autoRenewable || type == .nonConsumable
  }

  @MainActor
  private static func purchase(_ product: Product, appContext: AppContext?) async throws -> Product.PurchaseResult {
    if #available(iOS 17.0, *),
       let scene = appContext?.utilities?.currentViewController()?.viewIfLoaded?.window?.windowScene {
      return try await product.purchase(confirmIn: scene)
    }
    return try await product.purchase()
  }
}
