import WidgetKit
import SwiftUI
import SwiftData
import AppIntents

// Таргет виджета. Также нужны файлы из Shared/: Models.swift, SharedStore.swift, IncrementActionIntent.swift.

@main
struct ActionCounterWidgetBundle: WidgetBundle {
    var body: some Widget {
        ActionCounterWidget()
    }
}

struct ActionCounterWidget: Widget {
    let kind = "ActionCounterWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: CounterProvider()) { entry in
            CounterWidgetView(entry: entry)
        }
        .configurationDisplayName("Счётчик действий")
        .description("Отмечайте действия прямо с экрана «Домой». Показываются первые 4 действия.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - Данные

struct WidgetActionItem: Identifiable {
    let id: String          // ActionType.uid
    let name: String
    let emoji: String
    let colorIndex: Int
    let count: Int
    let goal: Int
}

struct CounterEntry: TimelineEntry {
    let date: Date
    let items: [WidgetActionItem]
}

struct CounterProvider: TimelineProvider {
    func placeholder(in context: Context) -> CounterEntry {
        CounterEntry(date: .now, items: [
            WidgetActionItem(id: "1", name: "Вода", emoji: "💧", colorIndex: 0, count: 3, goal: 8),
            WidgetActionItem(id: "2", name: "Прогулка", emoji: "🚶", colorIndex: 1, count: 1, goal: 0),
            WidgetActionItem(id: "3", name: "Кофе", emoji: "☕️", colorIndex: 2, count: 2, goal: 0),
            WidgetActionItem(id: "4", name: "Чтение", emoji: "📖", colorIndex: 4, count: 0, goal: 1)
        ])
    }

    func getSnapshot(in context: Context, completion: @escaping (CounterEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : loadEntry())
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CounterEntry>) -> Void) {
        let calendar = Calendar.current
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: .now))
            ?? .now.addingTimeInterval(3600)
        // Обновить в полночь, чтобы счётчики обнулились.
        completion(Timeline(entries: [loadEntry()], policy: .after(tomorrow)))
    }

    private func loadEntry() -> CounterEntry {
        let context = ModelContext(SharedStore.container)
        let calendar = Calendar.current
        let start = calendar.startOfDay(for: .now)
        let end = calendar.date(byAdding: .day, value: 1, to: start) ?? start.addingTimeInterval(86_400)

        var actionsDescriptor = FetchDescriptor<ActionType>(sortBy: [SortDescriptor(\.sortOrder)])
        actionsDescriptor.fetchLimit = 4
        let actions = (try? context.fetch(actionsDescriptor)) ?? []

        let eventsDescriptor = FetchDescriptor<ActionEvent>(
            predicate: #Predicate { $0.timestamp >= start && $0.timestamp < end }
        )
        let events = (try? context.fetch(eventsDescriptor)) ?? []

        var counts: [UUID: Int] = [:]
        for event in events {
            if let id = event.action?.uid {
                counts[id, default: 0] += 1
            }
        }

        let items = actions.map { action in
            WidgetActionItem(
                id: action.uid.uuidString,
                name: action.name,
                emoji: action.emoji,
                colorIndex: action.colorIndex,
                count: counts[action.uid, default: 0],
                goal: action.dailyGoal
            )
        }
        return CounterEntry(date: .now, items: items)
    }
}

// MARK: - Вид

struct CounterWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: CounterEntry

    var body: some View {
        Group {
            if entry.items.isEmpty {
                VStack(spacing: 6) {
                    Image(systemName: "hand.tap")
                        .font(.title2)
                    Text("Добавьте действия в приложении")
                        .font(.caption)
                        .multilineTextAlignment(.center)
                }
            } else if family == .systemSmall {
                smallLayout
            } else {
                HStack(spacing: 8) {
                    ForEach(entry.items) { item in
                        WidgetButton(item: item, compact: false)
                    }
                }
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
    }

    /// Сетка 2×2.
    private var smallLayout: some View {
        let items = entry.items
        return VStack(spacing: 6) {
            ForEach(Array(stride(from: 0, to: items.count, by: 2)), id: \.self) { index in
                HStack(spacing: 6) {
                    WidgetButton(item: items[index], compact: true)
                    if index + 1 < items.count {
                        WidgetButton(item: items[index + 1], compact: true)
                    } else {
                        Color.clear
                    }
                }
            }
        }
    }
}

struct WidgetButton: View {
    let item: WidgetActionItem
    let compact: Bool

    private var goalMet: Bool { item.goal > 0 && item.count >= item.goal }
    private var color: Color { ActionType.color(at: item.colorIndex) }

    var body: some View {
        Button(intent: IncrementActionIntent(actionID: item.id)) {
            VStack(spacing: 2) {
                Text(item.emoji)
                    .font(compact ? .title3 : .title2)
                Text(item.goal > 0 ? "\(item.count)/\(item.goal)" : "\(item.count)")
                    .font(.system(compact ? .headline : .title3, design: .rounded).bold())
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                if !compact {
                    Text(item.name)
                        .font(.caption2)
                        .lineLimit(1)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(color.opacity(goalMet ? 0.38 : 0.18), in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
    }
}
