import SwiftUI
import SwiftData

/// Создание / редактирование вида действия.
struct ActionEditView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss

    let action: ActionType?
    let nextSortOrder: Int

    @State private var name: String
    @State private var emoji: String
    @State private var colorIndex: Int
    @State private var dailyGoal: Int
    @State private var reminderEnabled: Bool
    @State private var reminderTime: Date

    static let suggestedEmoji = ["✅", "💧", "☕️", "🚶", "🏃", "💪", "📖", "🧘",
                                 "🍎", "🚭", "📞", "✉️", "💊", "🦷", "😴", "🎯"]

    init(action: ActionType?, nextSortOrder: Int) {
        self.action = action
        self.nextSortOrder = nextSortOrder
        _name = State(initialValue: action?.name ?? "")
        _emoji = State(initialValue: action?.emoji ?? "✅")
        _colorIndex = State(initialValue: action?.colorIndex ?? 0)
        _dailyGoal = State(initialValue: action?.dailyGoal ?? 0)
        _reminderEnabled = State(initialValue: action?.reminderEnabled ?? false)

        let minutes = action?.reminderMinutes ?? 1200
        let time = Calendar.current.date(bySettingHour: minutes / 60, minute: minutes % 60,
                                         second: 0, of: .now) ?? .now
        _reminderTime = State(initialValue: time)
    }

    private var trimmedName: String {
        name.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Название") {
                    TextField("Например, «Стакан воды»", text: $name)
                }

                Section("Цель на день") {
                    Stepper(value: $dailyGoal, in: 0...200) {
                        Text(dailyGoal == 0 ? "Без цели" : "Цель: \(dailyGoal)")
                    }
                }

                Section {
                    Toggle("Напоминать каждый день", isOn: $reminderEnabled)
                    if reminderEnabled {
                        DatePicker("Время", selection: $reminderTime, displayedComponents: .hourAndMinute)
                    }
                } header: {
                    Text("Напоминание")
                } footer: {
                    Text("Если уведомления не приходят — разрешите их в Настройках → Уведомления.")
                }

                Section("Значок") {
                    TextField("Свой эмодзи", text: $emoji)
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 8), spacing: 8) {
                        ForEach(Self.suggestedEmoji, id: \.self) { item in
                            Text(item)
                                .font(.title2)
                                .frame(maxWidth: .infinity, minHeight: 36)
                                .background(
                                    emoji == item ? Color.accentColor.opacity(0.2) : Color.clear,
                                    in: RoundedRectangle(cornerRadius: 8)
                                )
                                .onTapGesture { emoji = item }
                        }
                    }
                }

                Section("Цвет") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 12) {
                        ForEach(ActionType.palette.indices, id: \.self) { index in
                            Circle()
                                .fill(ActionType.palette[index])
                                .frame(width: 36, height: 36)
                                .overlay {
                                    if index == colorIndex {
                                        Image(systemName: "checkmark")
                                            .font(.headline)
                                            .foregroundStyle(.white)
                                    }
                                }
                                .onTapGesture { colorIndex = index }
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .navigationTitle(action == nil ? "Новое действие" : "Изменить")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Отмена") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Готово") { save() }
                        .disabled(trimmedName.isEmpty)
                }
            }
            .onChange(of: reminderEnabled) { _, isOn in
                if isOn {
                    Task { _ = await ReminderScheduler.requestAuthorization() }
                }
            }
        }
    }

    private func save() {
        let cleanEmoji = emoji.trimmingCharacters(in: .whitespacesAndNewlines)
        let finalEmoji = cleanEmoji.isEmpty ? "✅" : String(cleanEmoji.prefix(1))
        let time = Calendar.current.dateComponents([.hour, .minute], from: reminderTime)
        let minutes = (time.hour ?? 20) * 60 + (time.minute ?? 0)

        let target: ActionType
        if let action {
            target = action
        } else {
            target = ActionType(name: trimmedName, emoji: finalEmoji,
                                colorIndex: colorIndex, sortOrder: nextSortOrder)
            context.insert(target)
        }
        target.name = trimmedName
        target.emoji = finalEmoji
        target.colorIndex = colorIndex
        target.dailyGoal = dailyGoal
        target.reminderEnabled = reminderEnabled
        target.reminderMinutes = minutes

        SharedStore.saveAndRefresh(context)

        ReminderScheduler.update(
            actionID: target.uid,
            enabled: reminderEnabled,
            title: target.title,
            goal: dailyGoal,
            minutes: minutes
        )
        dismiss()
    }
}
