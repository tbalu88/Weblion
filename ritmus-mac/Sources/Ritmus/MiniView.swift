import EventKit
import SwiftUI

/// Small always-at-hand window: today's events and a quick-add field.
struct MiniView: View {
    @EnvironmentObject var store: CalendarStore
    @State private var newTitle = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(Date().formatted(.dateTime.weekday(.wide).month().day()))
                .font(.headline)

            if !store.authorized {
                Text("Nincs naptár-hozzáférés.")
                    .foregroundStyle(.secondary)
                Spacer()
            } else {
                if store.events.isEmpty {
                    Text("Ma nincs esemény.")
                        .foregroundStyle(.secondary)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    List(store.events, id: \.eventIdentifier) { event in
                        HStack(spacing: 8) {
                            RoundedRectangle(cornerRadius: 2)
                                .fill(Color(cgColor: event.calendar.cgColor))
                                .frame(width: 3, height: 26)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(event.title ?? "(cím nélkül)")
                                    .font(.callout.weight(.medium))
                                    .lineLimit(1)
                                Text(event.isAllDay ? "Egész nap" : event.startDate.formatted(date: .omitted, time: .shortened))
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                    .listStyle(.inset)
                }

                TextField("Gyors esemény", text: $newTitle)
                    .textFieldStyle(.roundedBorder)
                    .onSubmit(add)
            }
        }
        .padding(14)
        .frame(width: 300, height: 400)
        .task {
            store.goToToday()
        }
    }

    private func add() {
        if store.quickAdd(newTitle) {
            newTitle = ""
        } else {
            NSSound.beep()
        }
    }
}
