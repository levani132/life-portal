import SwiftUI
import WidgetKit

/// LP-143: the home-screen and lock-screen widgets: today's food (calories left, protein, the
/// logging streak) and the next workout (with the week streak). They draw the numbers the app last
/// handed over (`LpWidgetStore`, in `App/LpWidgetData.swift`) and never call the API; at the
/// diary day's rollover they show the new day as empty until the app is opened. Light and dark
/// follow the phone; on the lock screen iOS tints them itself.

private enum LpColor {
    static let blue = Color(red: 59 / 255, green: 187 / 255, blue: 248 / 255)
    static let green = Color(red: 55 / 255, green: 214 / 255, blue: 155 / 255)
    static let amber = Color(red: 251 / 255, green: 191 / 255, blue: 36 / 255)
    static let red = Color(red: 248 / 255, green: 113 / 255, blue: 113 / 255)
}

private let foodLink = URL(string: "https://lifeportal.one/nutrition")!
private let trainingLink = URL(string: "https://lifeportal.one/training")!

struct LpWidgetEntry: TimelineEntry {
    let date: Date
    let snapshot: LpWidgetSnapshot?

    /// Today's food as the widget should show it: the snapshot's, or an empty new day after the rollover.
    var food: LpWidgetSnapshot.Food? {
        guard let snapshot, let food = snapshot.food else { return nil }
        if snapshot.day.isEmpty || LpWidgetStore.diaryDay(date, dayStartHour: snapshot.dayStartHour) == snapshot.day { return food }
        // A new day: nothing eaten yet. Yesterday's streak still stands if yesterday was logged.
        let yesterday = LpWidgetStore.diaryDay(date.addingTimeInterval(-86_400), dayStartHour: snapshot.dayStartHour)
        let streak = snapshot.day == yesterday && food.loggedToday ? food.loggingStreakDays : 0
        return .init(eatenKcal: 0, targetKcal: food.targetKcal, proteinEatenG: 0, proteinTargetG: food.proteinTargetG, loggingStreakDays: streak, loggedToday: false)
    }

    var training: LpWidgetSnapshot.Training? { snapshot?.training }
}

struct LpWidgetProvider: TimelineProvider {
    func placeholder(in context: Context) -> LpWidgetEntry {
        LpWidgetEntry(date: Date(), snapshot: .sample)
    }

    func getSnapshot(in context: Context, completion: @escaping (LpWidgetEntry) -> Void) {
        completion(LpWidgetEntry(date: Date(), snapshot: LpWidgetStore.read() ?? (context.isPreview ? .sample : nil)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LpWidgetEntry>) -> Void) {
        let now = Date()
        let snapshot = LpWidgetStore.read()
        guard let snapshot else {
            completion(Timeline(entries: [LpWidgetEntry(date: now, snapshot: nil)], policy: .never))
            return
        }
        // One entry now and one at the day's rollover; the app reloads the widgets whenever it has news.
        let rollover = LpWidgetStore.nextRollover(after: now, dayStartHour: snapshot.dayStartHour)
        completion(Timeline(entries: [LpWidgetEntry(date: now, snapshot: snapshot), LpWidgetEntry(date: rollover, snapshot: snapshot)], policy: .after(rollover.addingTimeInterval(3600))))
    }
}

// MARK: - Today's food

struct LpTodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LpToday", provider: LpWidgetProvider()) { entry in
            TodayView(entry: entry).widgetURL(foodLink)
        }
        .configurationDisplayName("Today’s food")
        .description("Calories left, protein and your logging streak.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

private struct TodayView: View {
    @Environment(\.widgetFamily) private var family
    let entry: LpWidgetEntry

    var body: some View {
        Group {
            if let food = entry.food {
                switch family {
                case .accessoryCircular: CircularFood(food: food)
                case .accessoryRectangular: RectangularFood(food: food)
                case .accessoryInline: Text(inlineFood(food))
                case .systemMedium: MediumToday(food: food, training: entry.training)
                default: SmallFood(food: food)
                }
            } else {
                Empty(family: family, text: "Open LifePortal to see today")
            }
        }
        .lpBackground(family)
    }
}

private func kcalLeft(_ food: LpWidgetSnapshot.Food) -> Int? {
    food.targetKcal.map { $0 - food.eatenKcal }
}

private func progress(_ value: Int, of target: Int?) -> Double {
    guard let target, target > 0 else { return 0 }
    return min(1, Double(value) / Double(target))
}

private func inlineFood(_ food: LpWidgetSnapshot.Food) -> String {
    let left = kcalLeft(food)
    let head = left.map { $0 >= 0 ? "\($0.formatted()) kcal left" : "\((-$0).formatted()) kcal over" } ?? "\(food.eatenKcal.formatted()) kcal"
    return food.loggingStreakDays > 1 ? "\(head) · \(food.loggingStreakDays)-day streak" : head
}

private struct Ring: View {
    let value: Double
    let color: Color
    var width: CGFloat = 8

    var body: some View {
        ZStack {
            Circle().stroke(color.opacity(0.18), lineWidth: width)
            Circle().trim(from: 0, to: value).stroke(color, style: StrokeStyle(lineWidth: width, lineCap: .round)).rotationEffect(.degrees(-90))
        }
    }
}

private struct KcalCentre: View {
    let food: LpWidgetSnapshot.Food

    var body: some View {
        let left = kcalLeft(food)
        VStack(spacing: 0) {
            Text((left.map { abs($0) } ?? food.eatenKcal).formatted())
                .font(.system(size: 22, weight: .bold, design: .rounded).monospacedDigit())
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Text(left == nil ? "kcal" : (left! >= 0 ? "kcal left" : "kcal over"))
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}

private struct StreakBadge: View {
    let days: Int

    var body: some View {
        if days > 1 {
            HStack(spacing: 2) {
                Image(systemName: "flame.fill").foregroundStyle(LpColor.amber)
                Text("\(days)").monospacedDigit()
            }
            .font(.caption.weight(.semibold))
        }
    }
}

private struct ProteinLine: View {
    let food: LpWidgetSnapshot.Food

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text("Protein").foregroundStyle(.secondary)
                Spacer(minLength: 4)
                Text(food.proteinTargetG.map { "\(food.proteinEatenG) / \($0) g" } ?? "\(food.proteinEatenG) g").monospacedDigit()
            }
            .font(.caption)
            if food.proteinTargetG != nil {
                GeometryReader { box in
                    ZStack(alignment: .leading) {
                        Capsule().fill(LpColor.blue.opacity(0.18))
                        Capsule().fill(LpColor.blue).frame(width: box.size.width * progress(food.proteinEatenG, of: food.proteinTargetG))
                    }
                }
                .frame(height: 5)
            }
        }
    }
}

private struct SmallFood: View {
    let food: LpWidgetSnapshot.Food

    var body: some View {
        VStack(spacing: 8) {
            HStack {
                Text("Today").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                Spacer()
                StreakBadge(days: food.loggingStreakDays)
            }
            ZStack {
                Ring(value: progress(food.eatenKcal, of: food.targetKcal), color: (kcalLeft(food) ?? 0) < 0 ? LpColor.red : LpColor.green)
                KcalCentre(food: food)
            }
            .frame(maxHeight: .infinity)
            ProteinLine(food: food)
        }
    }
}

private struct MediumToday: View {
    let food: LpWidgetSnapshot.Food
    let training: LpWidgetSnapshot.Training?

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                Ring(value: progress(food.eatenKcal, of: food.targetKcal), color: (kcalLeft(food) ?? 0) < 0 ? LpColor.red : LpColor.green, width: 10)
                KcalCentre(food: food)
            }
            .frame(width: 110)
            VStack(alignment: .leading, spacing: 8) {
                HStack {
                    Text("Today").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
                    Spacer()
                    StreakBadge(days: food.loggingStreakDays)
                }
                Text("\(food.eatenKcal.formatted())\(food.targetKcal.map { " of \($0.formatted())" } ?? "") kcal")
                    .font(.caption)
                    .monospacedDigit()
                ProteinLine(food: food)
                if let training {
                    Link(destination: trainingLink) {
                        HStack(spacing: 4) {
                            Image(systemName: "dumbbell.fill").foregroundStyle(LpColor.blue)
                            Text(training.inProgress ? "Workout in progress" : training.next.map { "Next: \($0.workoutName)" } ?? "\(training.workoutsThisWeek) workouts this week")
                                .lineLimit(1)
                        }
                        .font(.caption)
                    }
                }
            }
        }
    }
}

private struct CircularFood: View {
    let food: LpWidgetSnapshot.Food

    var body: some View {
        Gauge(value: progress(food.eatenKcal, of: food.targetKcal)) {
            Image(systemName: "fork.knife")
        } currentValueLabel: {
            Text(compact(kcalLeft(food).map { max(0, $0) } ?? food.eatenKcal))
        }
        .gaugeStyle(.accessoryCircularCapacity)
    }
}

private struct RectangularFood: View {
    let food: LpWidgetSnapshot.Food

    var body: some View {
        let left = kcalLeft(food)
        VStack(alignment: .leading, spacing: 1) {
            Text(left.map { $0 >= 0 ? "\($0.formatted()) kcal left" : "\((-$0).formatted()) kcal over" } ?? "\(food.eatenKcal.formatted()) kcal")
                .font(.headline)
                .widgetAccentable()
            Text(food.proteinTargetG.map { "Protein \(food.proteinEatenG) of \($0) g" } ?? "Protein \(food.proteinEatenG) g")
            if food.loggingStreakDays > 1 {
                Label("\(food.loggingStreakDays)-day streak", systemImage: "flame.fill")
            }
        }
        .font(.caption)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// "1.2k" in a lock-screen circle, which fits three or four characters.
private func compact(_ value: Int) -> String {
    value >= 1000 ? String(format: "%.1fk", Double(value) / 1000) : "\(value)"
}

// MARK: - Next workout

struct LpWorkoutWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "LpWorkout", provider: LpWidgetProvider()) { entry in
            WorkoutView(entry: entry).widgetURL(trainingLink)
        }
        .configurationDisplayName("Next workout")
        .description("Your next planned workout and your week streak.")
        .supportedFamilies([.systemSmall, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

private struct WorkoutView: View {
    @Environment(\.widgetFamily) private var family
    let entry: LpWidgetEntry

    var body: some View {
        Group {
            if let training = entry.training {
                switch family {
                case .accessoryCircular:
                    VStack(spacing: 0) {
                        Image(systemName: "dumbbell.fill").font(.caption)
                        Text("\(training.streakWeeks)").font(.title3.weight(.bold)).monospacedDigit()
                        Text("wk").font(.caption2)
                    }
                    .widgetAccentable()
                case .accessoryRectangular:
                    VStack(alignment: .leading, spacing: 1) {
                        Text(headline(training)).font(.headline).lineLimit(1).widgetAccentable()
                        if let next = training.next, !training.inProgress { Text(next.planName).lineLimit(1) }
                        Text(weekLine(training)).lineLimit(1)
                    }
                    .font(.caption)
                    .frame(maxWidth: .infinity, alignment: .leading)
                case .accessoryInline:
                    Text(headline(training))
                default:
                    SmallWorkout(training: training)
                }
            } else {
                Empty(family: family, text: "Open LifePortal to see your training")
            }
        }
        .lpBackground(family)
    }
}

private func headline(_ training: LpWidgetSnapshot.Training) -> String {
    if training.inProgress { return "Workout in progress" }
    if let next = training.next { return "Next: \(next.workoutName)" }
    return "\(training.workoutsThisWeek) this week"
}

private func weekLine(_ training: LpWidgetSnapshot.Training) -> String {
    let week = "\(training.workoutsThisWeek) this week"
    return training.streakWeeks > 1 ? "\(week) · \(training.streakWeeks)-week streak" : week
}

private struct SmallWorkout: View {
    let training: LpWidgetSnapshot.Training

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: "dumbbell.fill").foregroundStyle(LpColor.blue)
                Spacer()
                if training.streakWeeks > 1 {
                    HStack(spacing: 2) {
                        Image(systemName: "flame.fill").foregroundStyle(LpColor.amber)
                        Text("\(training.streakWeeks) wk").monospacedDigit()
                    }
                    .font(.caption.weight(.semibold))
                }
            }
            Spacer(minLength: 0)
            Text(training.inProgress ? "In progress" : training.next == nil ? "No plan yet" : "Next up")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text(training.inProgress ? "Your workout" : training.next?.workoutName ?? "Start a workout")
                .font(.headline)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
            if let next = training.next, !training.inProgress {
                Text(next.planName).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
            Text("\(training.workoutsThisWeek) this week").font(.caption2).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Shared

private struct Empty: View {
    let family: WidgetFamily
    let text: String

    var body: some View {
        switch family {
        case .accessoryInline: Text("LifePortal")
        case .accessoryCircular: Image(systemName: "sparkles")
        default:
            Text(text).font(.caption).foregroundStyle(.secondary).multilineTextAlignment(.center)
        }
    }
}

private extension View {
    /// iOS 17 wants the background declared for the system to place it; earlier versions draw it.
    @ViewBuilder
    func lpBackground(_ family: WidgetFamily) -> some View {
        let accessory = family == .accessoryCircular || family == .accessoryRectangular || family == .accessoryInline
        if #available(iOSApplicationExtension 17.0, *) {
            if accessory {
                containerBackground(for: .widget) { Color.clear }
            } else {
                containerBackground(for: .widget) { Color(uiColor: .systemBackground) }
            }
        } else if accessory {
            self
        } else {
            padding().background(Color(uiColor: .systemBackground))
        }
    }
}
