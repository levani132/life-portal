import Foundation

/// LP-143: what the home-screen and lock-screen widgets show. The web app reads it from the API
/// (`GET /widgets/today`) and hands it over through `LpWidgetsPlugin`; it is kept in the App Group
/// both the app and the LiveWorkout extension can read. The widgets never call the API, and signing
/// out clears it. Member of both targets.
struct LpWidgetSnapshot: Codable, Equatable {
    struct Food: Codable, Equatable {
        var eatenKcal: Int
        var targetKcal: Int?
        var proteinEatenG: Int
        var proteinTargetG: Int?
        var loggingStreakDays: Int
        var loggedToday: Bool
    }
    struct Next: Codable, Equatable {
        var planName: String
        var workoutName: String
    }
    struct Training: Codable, Equatable {
        var workoutsThisWeek: Int
        var streakWeeks: Int
        var inProgress: Bool
        var next: Next?
    }
    var day: String
    var dayStartHour: Int
    var food: Food?
    var training: Training?

    /// For the widget gallery and placeholders: never anyone's real numbers.
    static let sample = LpWidgetSnapshot(
        day: "",
        dayStartHour: 4,
        food: Food(eatenKcal: 1240, targetKcal: 2100, proteinEatenG: 92, proteinTargetG: 150, loggingStreakDays: 12, loggedToday: true),
        training: Training(workoutsThisWeek: 2, streakWeeks: 5, inProgress: false, next: Next(planName: "Upper / lower", workoutName: "Upper A"))
    )
}

enum LpWidgetStore {
    static let group = "group.one.lifeportal.app"
    private static let key = "lp.widgets.snapshot"

    static func read() -> LpWidgetSnapshot? {
        guard let data = UserDefaults(suiteName: group)?.data(forKey: key) else { return nil }
        return try? JSONDecoder().decode(LpWidgetSnapshot.self, from: data)
    }

    /// True when something changed, so the widgets are only reloaded then (iOS rations reloads).
    static func write(_ snapshot: LpWidgetSnapshot) -> Bool {
        guard snapshot != read(), let data = try? JSONEncoder().encode(snapshot) else { return false }
        UserDefaults(suiteName: group)?.set(data, forKey: key)
        return true
    }

    static func clear() {
        UserDefaults(suiteName: group)?.removeObject(forKey: key)
    }

    /// The diary day at `date`: before `dayStartHour` it is still the day before, as in the app.
    static func diaryDay(_ date: Date, dayStartHour: Int) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: date.addingTimeInterval(-Double(dayStartHour) * 3600))
    }

    /// The next moment the diary day changes after `date`.
    static func nextRollover(after date: Date, dayStartHour: Int) -> Date {
        let calendar = Calendar.current
        let today = calendar.date(bySettingHour: dayStartHour, minute: 0, second: 0, of: date) ?? date
        return today > date ? today : (calendar.date(byAdding: .day, value: 1, to: today) ?? date.addingTimeInterval(86_400))
    }
}
