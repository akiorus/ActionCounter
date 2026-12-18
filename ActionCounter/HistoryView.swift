import SwiftUI
import SwiftData
import UniformTypeIdentifiers

/// История: по дням, сколько раз было каждое действие. Экспорт в CSV.
struct HistoryView: View {
    @Query(sort: \ActionEvent.timestamp, order: .reverse) private var events: [ActionEvent]

    private struct Row: Identifiable {
        let action: ActionType
        let count: Int
        var id: UUID { action.uid }
    }

    private struct Day: Identifiable {
        let date: Date
        let rows: [Row]
        var id: Date { date }
        var total: Int { rows.reduce(0) { $0 + $1.count } }
    }

    private var days: [Day] {
        let calendar = Calendar.current
        let byDay = Dictionary(grouping: events) { calendar.startOfDay(for: $0.timestamp) }
        return byDay.keys.sorted(by: >).map { date in
            let byAction = Dictionary(grouping: byDay[date, default: []].compactMap(\.action)) { $0 }
            let rows = byAction
                .map { Row(action: $0.key, count: $0.value.count) }
                .sorted { $0.action.sortOrder < $1.action.sortOrder }
            return Day(date: date, rows: rows)
        }
    }

    var body: some View {
        NavigationStack {
            Group {
                if events.isEmpty {
                    ContentUnavailableView(
                        "Истории пока нет",
                        systemImage: "calendar",
                        description: Text("Отмечайте действия на вкладке «Сегодня».")
                    )
                } else {
                    List {
                        ForEach(days) { day in
                            Section {
                                ForEach(day.rows) { row in
                                    HStack {
                                        Text(row.action.emoji)
                                        Text(row.action.name)
                                        Spacer()
                                        Text(row.action.dailyGoal > 0
                                             ? "\(row.count) / \(row.action.dailyGoal)"
                                             : "\(row.count)")
                                            .font(.body.monospacedDigit().bold())
                                            .foregroundStyle(row.action.color)
                                    }
                                }
                            } header: {
                                HStack {
                                    Text(day.date.formatted(.dateTime.weekday(.abbreviated).day().month(.wide).year()))
                                    Spacer()
                                    Text("всего \(day.total)")
                                }
                            }
                        }
                    }
                }
            }
            .navigationTitle("История")
            .toolbar {
                ToolbarItem(placement: .primaryAction) {
                    ShareLink(
                        item: CSVExport(csv: makeCSV()),
                        preview: SharePreview("История действий.csv")
                    ) {
                        Label("Экспорт CSV", systemImage: "square.and.arrow.up")
                    }
                    .disabled(events.isEmpty)
                }
            }
        }
    }

    /// Все отметки, от старых к новым. Разделитель «;» и BOM — чтобы Excel открыл кириллицу как есть.
    private func makeCSV() -> String {
        let dateFormatter = DateFormatter()
        dateFormatter.locale = Locale(identifier: "ru_RU")
        dateFormatter.dateFormat = "dd.MM.yyyy"
        let timeFormatter = DateFormatter()
        timeFormatter.locale = Locale(identifier: "ru_RU")
        timeFormatter.dateFormat = "HH:mm:ss"

        var lines = ["Дата;Время;Действие;Эмодзи"]
        for event in events.reversed() {
            guard let action = event.action else { continue }
            lines.append([
                dateFormatter.string(from: event.timestamp),
                timeFormatter.string(from: event.timestamp),
                csvField(action.name),
                csvField(action.emoji)
            ].joined(separator: ";"))
        }
        return "\u{FEFF}" + lines.joined(separator: "\r\n")
    }

    private func csvField(_ text: String) -> String {
        guard text.contains(where: { $0 == ";" || $0 == "\"" || $0.isNewline }) else { return text }
        return "\"" + text.replacingOccurrences(of: "\"", with: "\"\"") + "\""
    }
}

/// CSV-файл для системного меню «Поделиться» (Файлы, почта, мессенджеры).
struct CSVExport: Transferable {
    let csv: String

    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(exportedContentType: .commaSeparatedText) { export in
            let stamp = Date.now.formatted(.iso8601.year().month().day())
            let url = FileManager.default.temporaryDirectory
                .appendingPathComponent("История действий \(stamp).csv")
            try Data(export.csv.utf8).write(to: url, options: .atomic)
            return SentTransferredFile(url)
        }
    }
}
