import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// LP-135: draws the workout's Live Activity. Everything it says comes from the app
/// (`LiveWorkoutAttributes`, in `App/LiveWorkoutShared.swift`); this only lays it out.
@main
struct LiveWorkoutBundle: WidgetBundle {
    var body: some Widget {
        LiveWorkoutWidget()
    }
}

struct LiveWorkoutWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: LiveWorkoutAttributes.self) { context in
            LockScreenView(context: context)
                .padding(16)
                .activitySystemActionForegroundColor(.primary)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: icon(context.state))
                        .font(.title2)
                        .foregroundStyle(.tint)
                        .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    WorkoutClock(state: context.state)
                        .font(.title2.monospacedDigit().weight(.semibold))
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 90, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.center) {
                    VStack(spacing: 2) {
                        Text(heading(context.state)).font(.headline).lineLimit(1)
                        if let label = context.state.setLabel {
                            Text(label).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    WorkoutButtons(context: context)
                }
            } compactLeading: {
                Image(systemName: icon(context.state)).foregroundStyle(.tint)
            } compactTrailing: {
                WorkoutClock(state: context.state)
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 48)
            } minimal: {
                Image(systemName: icon(context.state)).foregroundStyle(.tint)
            }
        }
    }
}

private func icon(_ state: LiveWorkoutAttributes.ContentState) -> String {
    if state.paused == true { return "pause.fill" }
    return state.resting() ? "timer" : "dumbbell.fill"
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

/// Counts down a running rest, otherwise up from the start. iOS ticks it; nothing is sent.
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

struct LockScreenView: View {
    let context: ActivityViewContext<LiveWorkoutAttributes>

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.state.title).font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    Text(heading(context.state)).font(.headline).lineLimit(1)
                    if let label = context.state.setLabel {
                        Text(label).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                Spacer(minLength: 8)
                WorkoutClock(state: context.state)
                    .font(.title.monospacedDigit().weight(.semibold))
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 120, alignment: .trailing)
            }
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
                        Label("Set done", systemImage: "checkmark").frame(maxWidth: .infinity)
                    }
                    .tint(.green)
                }
                if context.state.resting() {
                    Button(intent: LiveWorkoutActionIntent(action: "addRest", sessionId: id)) {
                        Label("+30 s", systemImage: "plus").frame(maxWidth: .infinity)
                    }
                }
            }
            .buttonStyle(.bordered)
            .font(.subheadline.weight(.semibold))
        }
    }
}
