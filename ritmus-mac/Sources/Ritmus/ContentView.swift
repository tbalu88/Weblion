import EventKit
import SwiftUI

struct ContentView: View {
    @EnvironmentObject var store: CalendarStore
    @State private var newTitle = ""

    var body: some View {
        NavigationSplitView {
            sidebar
        } detail: {
            VStack(alignment: .leading, spacing: 12) {
                header
                if store.authorized {
                    agenda
                    addBar
                } else {
                    Text("Ritmus needs access to your calendars. Allow it in System Settings → Privacy & Security → Calendars.")
                        .foregroundStyle(.secondary)
                }
            }
            .padding(20)
        }
    }

    private var sidebar: some View {
        List {
            Section("Naptárak") {
                ForEach(store.calendars, id: \.calendarIdentifier) { cal in
                    Toggle(isOn: Binding(
                        get: { !store.hiddenCalendarIDs.contains(cal.calendarIdentifier) },
                        set: { _ in store.toggle(cal) }
                    )) {
                        Label {
                            Text(cal.title)
                        } icon: {
                            Circle().fill(Color(cgColor: cal.cgColor)).frame(width: 10, height: 10)
                        }
                    }
                    .toggleStyle(.checkbox)
                }
            }
        }
        .navigationSplitViewColumnWidth(min: 180, ideal: 210)
    }

    private var header: some View {
        HStack {
            Button { store.move(byDays: -1) } label: { Image(systemName: "chevron.left") }
            Button("Ma") { store.goToToday() }
            Button { store.move(byDays: 1) } label: { Image(systemName: "chevron.right") }
            Spacer()
            Text(store.selectedDay.formatted(date: .complete, time: .omitted))
                .font(.title2.weight(.semibold))
            Spacer()
        }
        .buttonStyle(.borderless)
    }

    private var agenda: some View {
        Group {
            if store.events.isEmpty {
                Text("Nincs esemény ezen a napon.")
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(store.events, id: \.eventIdentifier) { event in
                    HStack(spacing: 12) {
                        RoundedRectangle(cornerRadius: 3)
                            .fill(Color(cgColor: event.calendar.cgColor))
                            .frame(width: 4, height: 36)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(event.title ?? "(cím nélkül)").font(.body.weight(.medium))
                            Text(timeText(for: event))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 2)
                }
                .listStyle(.inset)
            }
        }
    }

    private var addBar: some View {
        HStack {
            TextField("Új esemény, pl. Ebéd 12:30", text: $newTitle)
                .textFieldStyle(.roundedBorder)
                .onSubmit(addEvent)
            Button("Hozzáad", action: addEvent)
                .disabled(newTitle.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    /// Creates a one-hour event at 09:00 on the selected day in the first writable calendar.
    /// Parsing of free text ("12:30") is deliberately left out of this first version.
    private func addEvent() {
        let title = newTitle.trimmingCharacters(in: .whitespaces)
        guard !title.isEmpty,
              let calendar = store.calendars.first(where: { $0.allowsContentModifications }),
              let start = Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: store.selectedDay)
        else { return }
        do {
            try store.createEvent(title: title, start: start, minutes: 60, calendar: calendar)
            newTitle = ""
        } catch {
            NSSound.beep()
        }
    }

    private func timeText(for event: EKEvent) -> String {
        if event.isAllDay { return "Egész nap" }
        let f = DateFormatter()
        f.timeStyle = .short
        f.dateStyle = .none
        return "\(f.string(from: event.startDate)) – \(f.string(from: event.endDate))"
    }
}
