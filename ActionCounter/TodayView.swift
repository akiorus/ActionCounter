import SwiftUI
import SwiftData
import Combine

/// Главный экран: плитки действий, тап = +1 за сегодня.
struct TodayView: View {
    @State private var today = Date()

    var body: some View {
        NavigationStack {
            TodayContent(day: today)
                .id(Calendar.current.startOfDay(for: today))
                .navigationTitle(today.formatted(.dateTime.weekday(.wide).day().month(.wide)))
        }
        // Смена дня в полночь, пока приложение открыто.
        .onReceive(
            NotificationCenter.default
                .publisher(for: .NSCalendarDayChanged)
                .receive(on: RunLoop.main)
        ) { _ in
            today = Date()
        }
    }
}

private struct TodayContent: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \ActionType.sortOrder) private var actions: [ActionType]
    @Query private var dayEvents: [ActionEvent]

    @State private var showingNew = false
    @State private var editing: ActionType?
    @State private var pendingDelete: ActionType?

    private let columns = [GridItem(.adaptive(minimum: 150), spacing: 12)]

    init(day: Date) {
        let calendar = Calendar.current
        let start = calendar.startOfDay(for: day)
        let end = calendar.date(byAdding: .day, value: 1, to: start) ?? start.addingTimeInterval(86_400)
        _dayEvents = Query(
            filter: #Predicate<ActionEvent> { $0.timestamp >= start && $0.timestamp < end },
            sort: \ActionEvent.timestamp
        )
    }

    var body: some View {
        let counts = countsByAction()

        Group {
            if actions.isEmpty {
                ContentUnavailableView {
                    Label("Действий пока нет", systemImage: "hand.tap")
                } description: {
                    Text("Добавьте то, что хотите считать за день.")
                } actions: {
                    Button("Добавить действие") { showingNew = true }
                        .buttonStyle(.borderedProminent)
                }
            } else {
                ScrollView {
                    LazyVGrid(columns: columns, spacing: 12) {
                        ForEach(actions) { action in
                            let count = counts[action.uid, default: 0]
                            ActionTile(action: action, count: count)
                                .onTapGesture { increment(action) }
                                .contextMenu {
                                    Button("Отменить последнее", systemImage: "minus.circle") {
                                        decrement(action)
                                    }
                                    .disabled(count == 0)
                                    Button("Изменить", systemImage: "pencil") {
                                        editing = action
                                    }
                                    Button("Удалить", systemImage: "trash", role: .destructive) {
                                        pendingDelete = action
                                    }
                                }
                        }
                    }
                    .padding()

                    Text("Тап — +1. Долгое нажатие — отменить, изменить, удалить.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                        .padding(.bottom)
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button { showingNew = true } label: {
                    Label("Добавить", systemImage: "plus")
                }
            }
        }
        .sheet(isPresented: $showingNew) {
            ActionEditView(action: nil, nextSortOrder: (actions.map(\.sortOrder).max() ?? -1) + 1)
        }
        .sheet(item: $editing) { action in
            ActionEditView(action: action, nextSortOrder: action.sortOrder)
        }
        .alert(
            "Удалить «\(pendingDelete?.name ?? "")»?",
            isPresented: Binding(
                get: { pendingDelete != nil },
                set: { if !$0 { pendingDelete = nil } }
            )
        ) {
            Button("Удалить", role: .destructive) {
                if let action = pendingDelete {
                    ReminderScheduler.remove(actionID: action.uid)
                    context.delete(action)
                    SharedStore.saveAndRefresh(context)
                }
                pendingDelete = nil
            }
            Button("Отмена", role: .cancel) { pendingDelete = nil }
        } message: {
            Text("Вся история по этому действию тоже удалится.")
        }
    }

    private func countsByAction() -> [UUID: Int] {
        var result: [UUID: Int] = [:]
        for event in dayEvents {
            if let id = event.action?.uid {
                result[id, default: 0] += 1
            }
        }
        return result
    }

    private func increment(_ action: ActionType) {
        let event = ActionEvent(timestamp: .now)
        context.insert(event)      // сначала в контекст, потом связь — иначе SwiftData может упасть
        event.action = action
        SharedStore.saveAndRefresh(context)
    }

    private func decrement(_ action: ActionType) {
        // dayEvents отсортированы по времени — берём последнюю отметку этого действия.
        guard let last = dayEvents.last(where: { $0.action?.uid == action.uid }) else { return }
        context.delete(last)
        SharedStore.saveAndRefresh(context)
    }
}

struct ActionTile: View {
    let action: ActionType
    let count: Int

    private var goal: Int { action.dailyGoal }
    private var goalMet: Bool { goal > 0 && count >= goal }

    var body: some View {
        VStack(spacing: 6) {
            Text(action.emoji)
                .font(.system(size: 36))
            Text(action.name)
                .font(.headline)
                .multilineTextAlignment(.center)
                .lineLimit(2)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text("\(count)")
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                    .contentTransition(.numericText())
                if goal > 0 {
                    Text("/ \(goal)")
                        .font(.title3)
                        .foregroundStyle(.secondary)
                }
            }
            if goal > 0 {
                ProgressView(value: Double(min(count, goal)), total: Double(goal))
                    .tint(action.color)
                    .padding(.horizontal, 12)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 160)
        .padding(.vertical, 12)
        .padding(.horizontal, 8)
        .background(action.color.opacity(goalMet ? 0.32 : 0.18), in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(action.color.opacity(0.5), lineWidth: 1))
        .overlay(alignment: .topTrailing) {
            if goalMet {
                Image(systemName: "checkmark.seal.fill")
                    .font(.title3)
                    .foregroundStyle(action.color)
                    .padding(10)
            }
        }
        .contentShape(RoundedRectangle(cornerRadius: 20))
        .animation(.snappy, value: count)
        .sensoryFeedback(.increase, trigger: count)
    }
}
