import EventKit
import ExpoModulesCore
import Foundation

final class AppleCalendarReader {
  private let store = EKEventStore()

  static func permission() -> String {
    let status = EKEventStore.authorizationStatus(for: .event)
    if #available(iOS 17.0, *) {
      if status == .fullAccess { return "granted" }
    } else if status == .authorized {
      return "granted"
    }

    switch status {
    case .notDetermined: return "undetermined"
    case .restricted: return "restricted"
    default: return "denied"
    }
  }

  func requestPermission(_ promise: Promise) {
    let current = Self.permission()
    if current != "undetermined" {
      // 書き込み専用からフルアクセスへの変更は iOS の設定から行う。
      promise.resolve(current)
      return
    }

    let complete: @Sendable (Bool, Error?) -> Void = { _, error in
      let status = Self.permission()
      if error != nil && status == "undetermined" {
        promise.reject("ERR_CALENDAR_PERMISSION", "カレンダーの権限を取得できませんでした")
      } else {
        promise.resolve(status)
      }
    }

    if #available(iOS 17.0, *) {
      store.requestFullAccessToEvents(completion: complete)
    } else {
      store.requestAccess(to: .event, completion: complete)
    }
  }

  func listCalendars() -> [[String: String]] {
    guard Self.permission() == "granted" else { return [] }
    return store.calendars(for: .event).map { calendar in
      [
        "id": calendar.calendarIdentifier,
        "title": calendar.title,
        "accountName": calendar.source?.title ?? "",
      ]
    }
  }

  func listEvents(_ ids: [String], from: String, through: String) throws -> [[String: Any]] {
    guard Self.permission() == "granted", !ids.isEmpty else { return [] }

    let selected = Set(ids)
    let calendars = store.calendars(for: .event).filter { selected.contains($0.calendarIdentifier) }
    // nil や空のカレンダーで照会すると、選択外の予定を取得する可能性がある。
    guard !calendars.isEmpty else { return [] }

    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = .current
    let dayFormatter = DateFormatter()
    dayFormatter.locale = Locale(identifier: "en_US_POSIX")
    dayFormatter.calendar = calendar
    dayFormatter.timeZone = calendar.timeZone
    dayFormatter.dateFormat = "yyyy-MM-dd"

    guard let firstDay = dayFormatter.date(from: from),
          let lastDay = dayFormatter.date(from: through),
          dayFormatter.string(from: firstDay) == from,
          dayFormatter.string(from: lastDay) == through,
          firstDay <= lastDay,
          let dayAfterLast = calendar.date(byAdding: .day, value: 1, to: lastDay) else {
      throw Exception(name: "InvalidCalendarRange", description: "カレンダーの取得範囲が無効です")
    }

    let start = calendar.startOfDay(for: firstDay)
    let end = calendar.startOfDay(for: dayAfterLast)
    let predicate = store.predicateForEvents(withStart: start, end: end, calendars: calendars)
    let timestampFormatter = ISO8601DateFormatter()
    timestampFormatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]

    return store.events(matching: predicate).compactMap { event -> [String: Any]? in
      guard event.status != .canceled,
            let eventId = event.eventIdentifier,
            let eventCalendar = event.calendar,
            let eventStart = event.startDate,
            let eventEnd = event.endDate,
            selected.contains(eventCalendar.calendarIdentifier),
            eventEnd >= eventStart,
            eventStart < end,
            eventEnd > start || eventStart == start else { return nil }

      let format: (Date) -> String = event.isAllDay ? dayFormatter.string(from:) : timestampFormatter.string(from:)
      let id: String
      let seriesId: String?
      if let occurrence = event.occurrenceDate {
        let recurringId = event.calendarItemExternalIdentifier ?? eventId
        // 移動された繰り返し予定も元の発生日で識別する。
        id = "\(recurringId):\(format(occurrence))"
        seriesId = recurringId
      } else {
        id = eventId
        seriesId = nil
      }

      let endForDisplay: Date
      if event.isAllDay, eventEnd == eventStart || eventEnd != calendar.startOfDay(for: eventEnd) {
        endForDisplay = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: eventEnd)) ?? eventEnd
      } else {
        endForDisplay = eventEnd
      }

      return [
        "calendarId": eventCalendar.calendarIdentifier,
        "id": id,
        "title": event.title ?? "",
        "startsAt": format(eventStart),
        "endsAt": format(endForDisplay),
        "allDay": event.isAllDay,
        "seriesId": seriesId as Any? ?? NSNull(),
      ]
    }
  }
}
