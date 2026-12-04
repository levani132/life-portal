import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// LP-135: draws the workout's Live Activity. Everything it says comes from the app
/// (`LiveWorkoutAttributes`, in `App/LiveWorkoutShared.swift`); this only lays it out, in the app's
/// own colours (the icon's blue and green on its dark navy).
@main
struct LiveWorkoutBundle: WidgetBundle {
    var body: some Widget {
        LiveWorkoutWidget()
        // LP-143: home-screen and lock-screen widgets (`LpHomeWidgets.swift`).
        LpTodayWidget()
        LpWorkoutWidget()
    }
}

private enum Brand {
    static let blue = Color(red: 59 / 255, green: 187 / 255, blue: 248 / 255)
    static let green = Color(red: 55 / 255, green: 214 / 255, blue: 155 / 255)
    static let navy = Color(red: 17 / 255, green: 22 / 255, blue: 34 / 255)
    static let amber = Color(red: 251 / 255, green: 191 / 255, blue: 36 / 255)
}

struct LiveWorkoutWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveWorkoutAttributes.self) { context in
            LockScreenView(context: context)
                .padding(16)
                .activityBackgroundTint(Brand.navy)
                .activitySystemActionForegroundColor(.white)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    AppMark(size: 30).padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    WorkoutClock(state: context.state)
                        .font(.title2.monospacedDigit().weight(.semibold))
                        .foregroundStyle(accent(context.state))
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 90, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(spacing: 2) {
                        Text(heading(context.state)).font(.headline).lineLimit(1)
                        SetLine(state: context.state).font(.caption)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 8) {
                        RestBar(state: context.state)
                        WorkoutButtons(context: context)
                    }
                }
            } compactLeading: {
                Image(systemName: icon(context.state)).foregroundStyle(accent(context.state))
            } compactTrailing: {
                WorkoutClock(state: context.state)
                    .monospacedDigit()
                    .foregroundStyle(accent(context.state))
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 48)
            } minimal: {
                Image(systemName: icon(context.state)).foregroundStyle(accent(context.state))
            }
            .keylineTint(Brand.green)
        }
    }
}

private func icon(_ state: LiveWorkoutAttributes.ContentState) -> String {
    if state.paused == true { return "pause.fill" }
    return state.resting() ? "timer" : "dumbbell.fill"
}

/// Green while working, blue while resting, amber while paused.
private func accent(_ state: LiveWorkoutAttributes.ContentState) -> Color {
    if state.paused == true { return Brand.amber }
    return state.resting() ? Brand.blue : Brand.green
}

private func heading(_ state: LiveWorkoutAttributes.ContentState) -> String {
    if state.paused == true { return "Paused · \(state.exercise ?? state.title)" }
    if state.resting() { return "Rest · next: \(state.exercise ?? state.title)" }
    return state.exercise ?? state.title
}

/// A clock standing still, while paused: h:mm:ss or m:ss.
private func clock(_ seconds: Int) -> String {
    let h = seconds / 3600, m = (seconds % 3600) / 60, s = seconds % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%d:%02d", m, s)
}

/// The app's icon: its mark on a white disc, as on the home screen.
struct AppMark: View {
    let size: CGFloat
    var body: some View {
        Image("LpMark")
            .resizable()
            .scaledToFit()
            .padding(size * 0.06)
            .frame(width: size, height: size)
            .background(Circle().fill(.white))
            .clipShape(Circle())
    }
}

/// Counts down a running rest, otherwise up from the start; stands still while paused. iOS ticks it.
struct WorkoutClock: View {
    let state: LiveWorkoutAttributes.ContentState

    var body: some View {
        if state.paused == true {
            Text(clock(state.elapsedSeconds ?? 0))
        } else if let end = state.restEndsAt, end > Date() {
            Text(timerInterval: Date()...end, countsDown: true)
        } else {
            Text(state.startedAt, style: .timer)
        }
    }
}

/// "Set 3 of 4" and, in a coloured chip, what Set done will log: "60 kg × 10".
struct SetLine: View {
    let state: LiveWorkoutAttributes.ContentState

    var body: some View {
        HStack(spacing: 6) {
            if let label = state.setLabel {
                Text(label).foregroundStyle(.white.opacity(0.7)).lineLimit(1)
            }
            if let detail = state.setDetail, state.paused != true {
                Text(detail)
                    .font(.subheadline.weight(.semibold).monospacedDigit())
                    .foregroundStyle(Brand.navy)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 2)
                    .background(Capsule().fill(accent(state)))
                    .lineLimit(1)
            }
        }
    }
}

/// How much of the rest is left, emptying as it runs (iOS animates it).
struct RestBar: View {
    let state: LiveWorkoutAttributes.ContentState

    var body: some View {
        if state.paused != true, let end = state.restEndsAt, end > Date() {
            let start = min(state.restStartedAt ?? end.addingTimeInterval(-90), end.addingTimeInterval(-1))
            ProgressView(timerInterval: start...end, countsDown: true) { EmptyView() } currentValueLabel: { EmptyView() }
                .progressViewStyle(.linear)
                .tint(Brand.blue)
        }
    }
}

struct LockScreenView: View {
    let context: ActivityViewContext<LiveWorkoutAttributes>

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 10) {
                AppMark(size: 34)
                VStack(alignment: .leading, spacing: 1) {
                    Text(context.state.title.uppercased())
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(accent(context.state))
                        .lineLimit(1)
                    Text(heading(context.state))
                        .font(.headline)
                        .foregroundStyle(.white)
                        .lineLimit(1)
                }
                Spacer(minLength: 8)
                WorkoutClock(state: context.state)
                    .font(.title.monospacedDigit().weight(.bold))
                    .foregroundStyle(accent(context.state))
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 120, alignment: .trailing)
            }
            SetLine(state: context.state).font(.subheadline)
            RestBar(state: context.state)
            WorkoutButtons(context: context)
        }
    }
}

/// Set done and +30 s, from iOS 17. Before that, tapping the activity opens the app.
struct WorkoutButtons: View {
    let context: ActivityViewContext<LiveWorkoutAttributes>

    var body: some View {
        if #available(iOS 17.0, *) {
            let id = context.attributes.sessionId
            HStack(spacing: 8) {
                if context.state.canLogSet && context.state.paused != true {
                    Button(intent: LiveWorkoutActionIntent(action: "setDone", sessionId: id)) {
                        Label(context.state.setDetail.map { "Done · \($0)" } ?? "Set done", systemImage: "checkmark")
                            .lineLimit(1)
                            .frame(maxWidth: .infinity)
                    }
                    .tint(Brand.green)
                }
                if context.state.resting() && context.state.paused != true {
                    Button(intent: LiveWorkoutActionIntent(action: "addRest", sessionId: id)) {
                        Label("+30 s", systemImage: "plus").frame(maxWidth: .infinity)
                    }
                    .tint(Brand.blue)
                }
            }
            .buttonStyle(.borderedProminent)
            .foregroundStyle(Brand.navy)
            .font(.subheadline.weight(.semibold))
        }
    }
}
