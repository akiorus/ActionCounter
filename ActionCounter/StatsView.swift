import SwiftUI
import SwiftData
import Charts

/// Статистика: график по дням и итоги за период.
struct StatsView: View {
    @State private var period = 7
    @State private var selectedActionID: UUID?

    var body: some View {
        NavigationStack {
            StatsContent(days: period, period: $period, selectedActionID: $selectedActionID)
                .id(period)
                .navigationTitle("Статистика")
        }
    }
}

private struct StatsContent: View {
    @Query(sort: \ActionType.sortOrder) private var actions: [ActionType]
    @Query private var events: [ActionEvent]
    @Binding var period: Int
    @Binding var selectedActionID: UUID?

    let days: Int
    let start: Date
    let end: Date

    private struct Point: Identifiable {
        let id: String
        let day: Date
        let series: String
        let count: Int
    }

    init(days: Int, period: Binding<Int>, selectedActionID: Binding<UUID?>) {
        let calendar = Calendar.current
        let end = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: .now)) ?? .now
        let start = calendar.date(byAdding: .day, value: -days, to: end) ?? end
        self.days = days
        self.start = start
        self.end = end
        _period = period
        _selectedActionID = selectedActionID
        _events = Query(
            filter: #Predicate<ActionEvent> { $0.timestamp >= start && $0.timestamp < end },
            sort: \ActionEvent.timestamp
        )
    }

    private var selectedAction: ActionType? {
        guard let id = selectedActionID else { return nil }
        return actions.first { $0.uid == id }
    }

    private var filteredEvents: [ActionEvent] {
        guard let id = selectedActionID else { return events }
        return events.filter { $0.action?.uid == id }
    }

    private var dailyTotals: [Date: Int] {
        let calendar = Calendar.current
        return Dictionary(grouping: filteredEvents) { calendar.startOfDay(for: $0.timestamp) }
            .mapValues(\.count)
    }

    private var points: [Point] {
        let calendar = Calendar.current
        var result: [Point] = []
        let byDay = Dictionary(grouping: filteredEvents) { calendar.startOfDay(for: $0.timestamp) }
        for (day, dayEvents) in byDay {
            let byAction = Dictionary(grouping: dayEvents.compactMap(\.action)) { $0 }
            for (action, list) in byAction {
                result.append(Point(
                    id: "\(day.timeIntervalSince1970)-\(action.uid.uuidString)",
                    day: day,
                    series: action.title,
                    count: list.count
                ))
            }
        }
        return result
    }

    /// Дни периода, от старого к новому.
    private var dayList: [Date] {
        let calendar = Calendar.current
        return (0..<days).compactMap { calendar.date(byAdding: .day, value: $0, to: start) }
    }

    private var goalDays: Int {
        guard let goal = selectedAction?.dailyGoal, goal > 0 else { return 0 }
        let totals = dailyTotals
        return dayList.filter { totals[$0, default: 0] >= goal }.count
    }

    /// Серия дней подряд с выполненной целью (сегодня, если ещё не выполнено, серию не рвёт).
    private var streak: Int {
        guard let goal = selectedAction?.dailyGoal, goal > 0 else { return 0 }
        let totals = dailyTotals
        var result = 0
        for (offset, day) in dayList.reversed().enumerated() {
            if totals[day, default: 0] >= goal {
                result += 1
            } else if offset == 0 {
                continue
            } else {
                break
            }
        }
        return result
    }

    var body: some View {
        let total = filteredEvents.count
        let average = Double(total) / Double(max(days, 1))
        let best = dailyTotals.max { $0.value < $1.value }
        let goal = selectedAction?.dailyGoal ?? 0

        List {
            Section {
                Picker("Период", selection: $period) {
                    Text("7 дней").tag(7)
                    Text("30 дней").tag(30)
                    Text("90 дней").tag(90)
                }
                .pickerStyle(.segmented)

                Picker("Действие", selection: $selectedActionID) {
                    Text("Все действия").tag(UUID?.none)
                    ForEach(actions) { action in
                        Text(action.title).tag(UUID?.some(action.uid))
                    }
                }
            }

            Section("По дням") {
                if filteredEvents.isEmpty {
                    Text("Нет отметок за период")
                        .foregroundStyle(.secondary)
                } else {
                    Chart {
                        ForEach(points) { point in
                            BarMark(
                                x: .value("День", point.day, unit: .day),
                                y: .value("Количество", point.count)
                            )
                            .foregroundStyle(by: .value("Действие", point.series))
                        }
                        if goal > 0 {
                            RuleMark(y: .value("Цель", goal))
                                .lineStyle(StrokeStyle(lineWidth: 1, dash: [5, 4]))
                                .foregroundStyle(.secondary)
                                .annotation(position: .top, alignment: .leading) {
                                    Text("цель \(goal)")
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                        }
                    }
                    .chartForegroundStyleScale(domain: actions.map(\.title), range: actions.map(\.color))
                    .chartXScale(domain: start...end)
                    .chartLegend(selectedActionID == nil ? .visible : .hidden)
                    .frame(height: 240)
                    .padding(.vertical, 8)
                }
            }

            Section("Итоги") {
                LabeledContent("Всего", value: "\(total)")
                LabeledContent("В среднем за день",
                               value: average.formatted(.number.precision(.fractionLength(1))))
                if let best {
                    LabeledContent("Лучший день",
                                   value: "\(best.value) — \(best.key.formatted(.dateTime.day().month(.wide)))")
                }
                if goal > 0 {
                    LabeledContent("Дней с выполненной целью", value: "\(goalDays) из \(days)")
                    LabeledContent("Серия", value: "\(streak) дн.")
                }
            }
        }
    }
}
