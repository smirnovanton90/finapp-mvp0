import SwiftUI
import UIKit

private extension Image {
    init(webIcon name: String) {
        self.init(uiImage: UIImage(named: name + ".png") ?? UIImage())
    }
}

private extension Color {
    init(rgb: Int) {
        self.init(red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255, blue: Double(rgb & 255) / 255)
    }
    static let accent = Color(rgb: 0x7F5CFF)
    static let muted = Color(rgb: 0xB5AEE6).opacity(0.7)
    static let fill = Color(rgb: 0x5D5FD7)
}

private extension Font {
    static func codec(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .custom("CodecProVariable-Regular", fixedSize: size).weight(weight)
    }
}

private struct AuthField: View {
    let title: String
    @Binding var value: String
    var password = false
    var registering = false
    @State private var revealed = false
    @FocusState private var focused: Bool

    var body: some View {
        let prompt = Text(title).foregroundColor(Color(rgb: 0xC5BFF1).opacity(0.6))
        HStack {
            Group {
                if password && !revealed {
                    SecureField(title, text: $value, prompt: prompt)
                } else {
                    TextField(title, text: $value, prompt: prompt)
                }
            }
            .focused($focused)
            .textContentType(password ? (registering ? .newPassword : .password) : .username)
            .textInputAutocapitalization(.never).autocorrectionDisabled()
            .foregroundStyle(.white.opacity(0.85))
            if password {
                Button {
                    revealed.toggle()
                    focused = true
                } label: {
                    Image(systemName: revealed ? "eye.slash" : "eye.fill")
                        .foregroundStyle(Color(rgb: 0x8E81E6).opacity(0.3))
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }
                .padding(.trailing, -12)
                .accessibilityLabel(revealed ? "Скрыть пароль" : "Показать пароль")
            }
        }
        .font(.codec(16)).padding(.horizontal, 16).frame(height: 50)
        .background(Color.fill.opacity(focused || !value.isEmpty ? 0.4 : 0.22), in: RoundedRectangle(cornerRadius: 9))
    }
}

struct LoginView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var login = ""
    @State private var password = ""
    @State private var repeated = ""
    @State private var registering = false
    @State private var busy = false
    @State private var error: String?
    @State private var server = ""
    @State private var showServer = false

    private var banner: some View {
        VStack(alignment: .leading, spacing: 0) {
            Image(webIcon: "finatik-icon").resizable().scaledToFit().frame(width: 56, height: 56)
                .contextMenu {
                    Button("Настроить сервер") { showServer = true }
                }
            Text("ФИНАТИК").font(.codec(40, .bold)).frame(height: 40).padding(.top, 16)
            Text("Полная картина Ваших финансов").font(.codec(16)).foregroundStyle(Color.muted)
                .frame(minHeight: 22).padding(.top, 12)
        }
        .padding(.horizontal, 24).padding(.bottom, 28)
        .frame(maxWidth: .infinity, minHeight: 280, alignment: .bottomLeading)
        .background(LinearGradient(stops: [
            .init(color: Color(rgb: 0xAB7AFF), location: 0),
            .init(color: Color(rgb: 0x5C29C7), location: 0.32),
            .init(color: Color(rgb: 0x1A0A33), location: 0.68),
            .init(color: Color(rgb: 0x08050D), location: 1)
        ], startPoint: .top, endPoint: .bottom), in: RoundedRectangle(cornerRadius: 28, style: .circular))
    }

    private func gradient(yandex: Bool = false) -> some View {
        GeometryReader { geo in
            let dx = (geo.size.width + geo.size.height) / (4 * max(1, geo.size.width))
            let dy = (geo.size.width + geo.size.height) / (4 * max(1, geo.size.height))
            let mid = Color(rgb: 0x6C5DD7).opacity(yandex ? 0.5 : 1)
            LinearGradient(stops: [
                .init(color: Color(rgb: 0x483BA6).opacity(yandex ? 0.72 : 1), location: 0),
                .init(color: mid, location: 0.57), .init(color: mid, location: 0.79),
                .init(color: Color(rgb: 0x9487F3).opacity(yandex ? 0.62 : 1), location: 1)
            ], startPoint: .init(x: 0.5-dx, y: 0.5-dy), endPoint: .init(x: 0.5+dx, y: 0.5+dy))
        }.clipShape(RoundedRectangle(cornerRadius: 10))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                banner.padding(.bottom, 2)
                Text(registering ? "Регистрация" : "Привет! 👋").font(.codec(24, .semibold)).frame(height: 24)
                if let error {
                    Text(error).font(.codec(14)).multilineTextAlignment(.center)
                        .foregroundStyle(Color(rgb: 0xFB4C4F)).padding(12).frame(maxWidth: .infinity)
                        .background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 8))
                }
                AuthField(title: registering ? "Введите желаемый логин" : "Логин", value: $login)
                AuthField(title: registering ? "Введите желаемый пароль" : "Пароль", value: $password, password: true, registering: registering)
                if registering {
                    AuthField(title: "Повторите введенный пароль", value: $repeated, password: true, registering: true)
                } else {
                    Button("Забыли пароль?") { error = "Грустно, конечно, но пока эта кнопка не работает 😉" }
                        .font(.codec(13, .medium)).foregroundStyle(Color.accent)
                        .frame(maxWidth: .infinity, minHeight: 20, alignment: .trailing)
                }
                Button(action: submit) {
                    Text(registering ? (busy ? "Регистрация..." : "Зарегистрироваться") : (busy ? "Вход..." : "Войти"))
                        .font(.codec(16, .medium)).frame(maxWidth: .infinity).frame(height: 50).background(gradient())
                }
                HStack(spacing: 4) {
                    Text(registering ? "Есть аккаунт?" : "Нет аккаунта?").foregroundStyle(Color.muted)
                    Button(registering ? "Войти" : "Зарегистрируйтесь") {
                        registering.toggle()
                        password = ""
                        repeated = ""
                        error = nil
                    }.foregroundStyle(Color.accent).font(.codec(14, .medium))
                }.font(.codec(14)).frame(minHeight: 20)
                if !registering {
                    Button { error = "Вход через Яндекс пока доступен только в веб-версии. Используйте логин и пароль." } label: {
                        HStack(spacing: 10) {
                            Image(webIcon: "counterparty-7736207543").resizable().frame(width: 20, height: 20).clipShape(Circle())
                            Text("Войти через Яндекс").font(.codec(15, .medium))
                        }.frame(maxWidth: .infinity).frame(height: 50).background(gradient(yandex: true))
                    }
                }
            }
            .padding(16).buttonStyle(.plain).foregroundStyle(.white).disabled(busy)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Color(rgb: 0x040308).ignoresSafeArea())
        .onAppear { server = session.baseURL }
        .alert("Настроить сервер", isPresented: $showServer) {
            TextField("Адрес API", text: $server).keyboardType(.URL).textInputAutocapitalization(.never)
            Button("Отмена", role: .cancel) { server = session.baseURL }
            Button("Готово") { }
        }
    }

    private func submit() {
        guard !busy else { return }
        guard !login.isEmpty, !password.isEmpty else { error = "Введите логин и пароль"; return }
        if registering && password != repeated { error = "Пароли не совпадают"; return }
        if registering && (login.count < 3 || password.count < 8) {
            error = "Логин должен содержать минимум 3 символа, пароль — минимум 8."
            return
        }
        busy = true
        error = nil
        Task {
            defer { busy = false }
            do {
                try await session.signIn(login: login, password: password, baseURL: server.trimmingCharacters(in: .whitespacesAndNewlines), register: registering)
            } catch { self.error = error.localizedDescription }
        }
    }
}


private enum SectionPage: String, Identifiable, CaseIterable {
    case home = "Дэшборд", assets = "Активы", transactions = "Транзакции"
    case plans = "Планы платежей", budgets = "Бюджеты", snapshots = "Срезы планов"
    case categories = "Категории", contacts = "Контрагенты", reports = "Отчеты"
    case assistant = "ИИ", menu = "Меню разделов"
    var id: String { rawValue }
    var icon: String {
        switch self {
        case .home: return "dashboard"
        case .assets: return "assets"
        case .transactions: return "transactions"
        case .plans: return "scheduled"
        case .budgets: return "goals"
        case .snapshots: return "checkpoint"
        case .categories: return "categories"
        case .contacts: return "contacts"
        case .reports: return "monthly-report"
        case .assistant: return "assistant"
        case .menu: return "menu"
        }
    }
}

private struct NavigationIcon: View {
    let page: SectionPage
    let selected: Bool
    var large = false
    var body: some View {
        let size: CGFloat = large ? 56 : page == .menu ? 44 : 32
        ZStack {
            if selected {
                RadialGradient(colors: [Color.accent.opacity(0.55), Color.accent.opacity(0.18), .clear],
                               center: .center, startRadius: 0, endRadius: large ? 36 : 28)
                    .blur(radius: 6)
            }
            Image(webIcon: page.icon).resizable().scaledToFit().frame(width: size, height: size)
        }
        .frame(maxWidth: .infinity).frame(height: large ? 72 : 56)
        .contentShape(Rectangle())
        .accessibilityLabel(page.rawValue)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}

private struct FloatingNavigation: View {
    let page: SectionPage
    let select: (SectionPage) -> Void
    private let items: [SectionPage] = [.home, .assets, .menu, .transactions, .assistant]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @GestureState private var finger: CGFloat?

    @ViewBuilder private var surface: some View {
        if #available(iOS 26.0, *) {
            Capsule().fill(.clear).glassEffect(.regular, in: Capsule())
        } else {
            Capsule().fill(.ultraThinMaterial)
                .overlay(Capsule().strokeBorder(.white.opacity(0.2), lineWidth: 0.8))
        }
    }

    private var lens: some View {
        Capsule()
            .fill(LinearGradient(colors: [.white.opacity(0.2), Color.accent.opacity(0.19)],
                                 startPoint: .top, endPoint: .bottom))
            .overlay(Capsule().strokeBorder(
                LinearGradient(colors: [.white.opacity(0.48), .white.opacity(0.04), .white.opacity(0.23)],
                               startPoint: .topLeading, endPoint: .bottomTrailing), lineWidth: 0.8))
            .shadow(color: .black.opacity(0.22), radius: 4, y: 2)
    }

    var body: some View {
        GeometryReader { proxy in
            let width = max(1, proxy.size.width / CGFloat(items.count))
            let index = items.firstIndex(of: page) ?? 2
            let position = min(4, max(0, finger.map { $0 / width - 0.5 } ?? CGFloat(index)))
            let active = Int(position.rounded())
            let motion: Animation? = reduceMotion ? nil : .spring(duration: 0.42, bounce: 0.24)
            ZStack(alignment: .leading) {
                lens.frame(width: width, height: 54)
                    .scaleEffect(x: finger == nil || reduceMotion ? 1 : 1.09,
                                 y: finger == nil || reduceMotion ? 1 : 1.06)
                    .offset(x: position * width)
                    .animation(finger == nil ? motion : nil, value: position)
                    .animation(motion, value: finger == nil)
                    .allowsHitTesting(false)
                HStack(spacing: 0) {
                    ForEach(items) { item in
                        Button { select(item) } label: {
                            NavigationIcon(page: item, selected: item == items[active])
                                .scaleEffect(item == items[active] && !reduceMotion ? 1.06 : 0.94)
                                .animation(motion, value: active)
                        }
                    }
                }
            }
            .buttonStyle(.plain)
            .contentShape(Rectangle())
            .highPriorityGesture(DragGesture(minimumDistance: 8)
                .updating($finger) { value, state, _ in state = value.location.x }
                .onEnded { value in
                    guard abs(value.translation.width) > abs(value.translation.height),
                          abs(value.location.y - 28) < 70 else { return }
                    select(items[min(4, max(0, Int(value.location.x / width)))])
                })
            .sensoryFeedback(.selection, trigger: active)
        }
        .frame(height: 56).padding(5)
        .background { surface }
        .shadow(color: .black.opacity(0.28), radius: 12, y: 6)
        .frame(maxWidth: 470).padding(.horizontal, 16).padding(.bottom, 4)
    }
}

private struct SectionMenu: View {
    let current: SectionPage
    let select: (SectionPage) -> Void
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        VStack {
            HStack {
                Spacer()
                Button { dismiss() } label: {
                    Image(systemName: "xmark").frame(width: 44, height: 44)
                }.accessibilityLabel("Закрыть")
            }
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 16), count: 3), spacing: 32) {
                    ForEach(SectionPage.allCases.filter { $0 != .menu && $0 != .assistant }) { item in
                        Button {
                            select(item)
                            dismiss()
                        } label: {
                            VStack(spacing: 10) {
                                NavigationIcon(page: item, selected: current == item, large: true)
                                Text(item.rawValue).font(.codec(15, .medium)).minimumScaleFactor(0.75)
                                    .foregroundStyle(current == item ? Color.accent : Color(rgb: 0xC5BFF1).opacity(0.6))
                            }
                        }.accessibilityElement(children: .ignore).accessibilityLabel(item.rawValue)
                    }
                }.padding(.vertical, 16)
            }.scrollBounceBehavior(.basedOnSize).defaultScrollAnchor(.center)
        }.buttonStyle(.plain).padding(20).background(Color.black.ignoresSafeArea())
    }
}

// Simulator-only entries stay separate from the remote account list.
private struct Entry: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var cents: Int
    var date = Date()
    var account: UUID?
    var contact = ""
    var planned = false
}

private struct LocalBook: Codable, Equatable {
    var wallets: [Entry] = []
    var entries: [Entry] = []
    var budgets: [Entry] = []
    var snapshots: [Entry] = []

    var actual: [Entry] { entries.filter { !$0.planned } }
    var plans: [Entry] { entries.filter(\.planned).sorted { $0.date < $1.date } }
    var month: [Entry] { actual.filter { Calendar.current.isDate($0.date, equalTo: Date(), toGranularity: .month) } }
    var income: Int { month.reduce(0) { $0 + max(0, $1.cents) } }
    var spending: Int { month.reduce(0) { $0 - min(0, $1.cents) } }
    var balances: [Account] {
        wallets.enumerated().map { index, wallet in
            let sum = actual.filter { $0.account == wallet.id }.reduce(wallet.cents) { $0 + $1.cents }
            return Account(id: -index-1, kind: sum < 0 ? "LIABILITY" : "ASSET", name: wallet.name,
                           typeCode: nil, cardKind: nil, closedAt: nil, archivedAt: nil,
                           cardAccountID: nil, balance: sum, currentValueRub: sum)
        }
    }
}

private struct AddEntry: View {
    let page: SectionPage
    @Binding var book: LocalBook
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var contact = ""
    @State private var sum = ""
    @State private var negative = true
    @State private var date = Date()
    @State private var wallet: UUID?
    private var operation: Bool { page == .transactions || page == .plans }
    private var cents: Int? {
        let value = sum.replacingOccurrences(of: ",", with: ".")
        guard value.range(of: #"^[0-9]{1,11}(\.[0-9]{1,2})?$"#, options: .regularExpression) != nil,
              let decimal = Decimal(string: value, locale: Locale(identifier: "en_US_POSIX")) else { return nil }
        return NSDecimalNumber(decimal: decimal * 100).intValue
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 16) {
                    if page != .budgets {
                        Picker("Тип", selection: $negative) {
                            Text(operation ? "Расход" : "Обязательство").tag(true)
                            Text(operation ? "Доход" : "Актив").tag(false)
                        }.pickerStyle(.segmented)
                    }
                    AuthField(title: page == .assets ? "Название счёта" : "Категория", value: $name)
                    AuthField(title: page == .assets ? "Начальный остаток, ₽" : "Сумма, ₽", value: $sum)
                        .keyboardType(.decimalPad)
                    if operation {
                        AuthField(title: "Контрагент (необязательно)", value: $contact)
                        Picker("Счёт", selection: $wallet) {
                            ForEach(book.wallets) { item in Text(item.name).tag(Optional(item.id)) }
                        }.pickerStyle(.menu).frame(maxWidth: .infinity, alignment: .leading)
                        DatePicker("Дата", selection: $date, in: ...((page == .plans) ? Date.distantFuture : Date()), displayedComponents: .date)
                            .environment(\.locale, Locale(identifier: "ru_RU"))
                    }
                    Button("Сохранить") {
                        guard let cents else { return }
                        let item = Entry(name: name.trimmingCharacters(in: .whitespacesAndNewlines),
                                         cents: negative && page != .budgets ? -cents : cents,
                                         date: date, account: wallet, contact: contact.trimmingCharacters(in: .whitespacesAndNewlines),
                                         planned: page == .plans)
                        switch page {
                        case .assets: book.wallets.append(item)
                        case .budgets:
                            book.budgets.removeAll { $0.name.lowercased() == item.name.lowercased() }
                            book.budgets.append(item)
                        default: book.entries.insert(item, at: 0)
                        }
                        dismiss()
                    }.buttonStyle(.borderedProminent).controlSize(.large)
                        .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || cents == nil ||
                                  (page != .assets && cents == 0) || (operation && wallet == nil))
                }.padding(16)
            }
            .navigationTitle(page == .assets ? "Новый счёт" : page == .budgets ? "Бюджет на месяц" : page == .plans ? "Новый план" : "Новая транзакция")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Отмена") { dismiss() } }
        }.tint(Color.accent)
        .onAppear { negative = operation; wallet = book.wallets.first?.id }
    }
}

struct DashboardView: View {

    @State private var page: SectionPage = .home
    @State private var tray = false
    @State private var editor: SectionPage?
    @State private var book = LocalBook()
    @State private var query = ""
    @State private var answer = ""
    @State private var ready = false
    private var local: Bool {
        guard let host = URL(string: session.baseURL)?.host else { return false }
        return ["localhost", "127.0.0.1"].contains(host)
    }
    private var storageKey: String { "finatik.simulator.v1." + session.userName.lowercased() }
    private var accounts: [Account] { remote + book.balances }
    private var bar: some View {
        FloatingNavigation(page: tray ? .menu : page) { item in
            if item == .menu { tray = true }
            else { select(item) }
        }
    }

    private func select(_ item: SectionPage) {
        query = ""
        page = item
    }

    private func add() {
        if page == .snapshots {
            book.snapshots.insert(Entry(name: "План • \(book.plans.count) операций", cents: book.plans.reduce(0) { $0 + $1.cents }), at: 0)
        } else if (page == .transactions || page == .plans) && book.wallets.isEmpty {
            editor = .assets
        } else { editor = page }
    }

    private func heading(_ icon: String, _ title: String, _ subtitle: String = "") -> some View {
        HStack(spacing: 8) {
            Image(webIcon: icon).resizable().scaledToFit().frame(width: 44, height: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.codec(22, .semibold)).tracking(-0.3)
                if !subtitle.isEmpty { Text(subtitle).font(.codec(14)).foregroundStyle(.white.opacity(0.55)) }
            }
            Spacer()
        }
    }

    private func card<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        content().frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 24).padding(.vertical, 18)
            .background(Color(rgb: 0x14152F), in: RoundedRectangle(cornerRadius: 10))
    }

    private var flow: some View {
        VStack(spacing: 12) {
            heading("cashflow", "Доходы и расходы", "за текущий месяц")
            card {
                HStack(spacing: 16) {
                    total("Доходы", book.income).foregroundStyle(Color(rgb: 0x34D399))
                    total("Расходы", -book.spending).foregroundStyle(Color(rgb: 0xFB4C4F))
                }
            }
        }
    }

    private var advice: String {
        if book.wallets.isEmpty { return "Добавьте первый счёт, чтобы начать учитывать доходы и расходы." }
        if book.actual.isEmpty { return "Добавьте первую транзакцию, чтобы увидеть движение денег за месяц." }
        return "За этот месяц разница между доходами и расходами составляет \(amount(book.income - book.spending)) ₽."
    }

    private var dashboard: some View {
        VStack(alignment: .leading, spacing: 32) {
            if local {
                VStack(spacing: 12) {
                    heading("ai-assistant", "ИИ-помощник")
                    Button {
                        select(book.wallets.isEmpty ? .assets : book.actual.isEmpty ? .transactions : .assistant)
                    } label: { card { Text(advice).font(.codec(16)).lineSpacing(5).multilineTextAlignment(.leading) } }
                }
                VStack(spacing: 12) {
                    heading("scheduled", "Плановые платежи")
                    Button { select(.plans) } label: {
                        card {
                            if let next = book.plans.first { entryRow(next) }
                            else { Text("Нет запланированных платежей").foregroundStyle(Color.muted) }
                        }
                    }
                }
            }
            VStack(spacing: 12) {
                heading("net-worth", "Чистые активы", "на текущий момент")
                Button { expanded = true } label: { summary }.disabled(loading)
            }
            if local { Button { select(.reports) } label: { flow } }
        }
    }

    private func entryRow(_ item: Entry) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(item.name).font(.codec(16, .medium))
                Text([item.date.formatted(.dateTime.day().month().year().locale(Locale(identifier: "ru_RU"))),
                      book.wallets.first(where: { $0.id == item.account })?.name ?? "", item.contact]
                    .filter { !$0.isEmpty }.joined(separator: " · "))
                    .font(.codec(13)).foregroundStyle(Color.muted)
            }
            Spacer()
            Text(amount(item.cents) + " ₽").foregroundStyle(Color(rgb: item.cents < 0 ? 0xFB4C4F : 0x34D399))
        }
    }

    @ViewBuilder private func grouped(_ rows: [Entry], contacts: Bool = false) -> some View {
        let groups = Dictionary(grouping: rows) { contacts ? $0.contact : $0.name }
        let names = groups.keys.filter { !$0.isEmpty && matches($0) }.sorted()
        if names.isEmpty { hint("Здесь появятся данные из ваших транзакций", .transactions) }
        ForEach(names, id: \.self) { name in
            let values = groups[name] ?? []
            DisclosureGroup {
                ForEach(values) { entryRow($0).padding(.top, 12) }
            } label: {
                HStack { Text(name); Spacer(); Text(amount(values.reduce(0) { $0 + $1.cents }) + " ₽") }
            }.padding(16).background(Color(rgb: 0x25243F), in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private func matches(_ text: String) -> Bool { query.isEmpty || text.localizedCaseInsensitiveContains(query) }

    private func hint(_ text: String, _ target: SectionPage) -> some View {
        card {
            VStack(alignment: .leading, spacing: 12) {
                Text(query.isEmpty ? text : "Ничего не найдено").foregroundStyle(Color.muted)
                if query.isEmpty && local {
                    Button(target == .assets ? "Добавить счёт" : target.rawValue) {
                        if target == .assets { editor = .assets } else { select(target) }
                    }.foregroundStyle(Color.accent)
                }
            }
        }
    }

    @ViewBuilder private var sectionContent: some View {
        if page == .home { dashboard }
        else if page == .assistant {
            VStack(spacing: 12) {
                Image(webIcon: "ai-assistant").resizable().scaledToFit().frame(width: 80, height: 80)
                Text("Привет! 👋").font(.codec(24, .semibold))
                Text("Что хотите обсудить?")
                Text("ИИ пока не подключён. Доступны локальные сводки.").foregroundStyle(Color.muted).font(.codec(14))
                if local {
                    Button { answer = advice } label: { card { Label("Итоги месяца", systemImage: "chart.bar") } }
                    Button { answer = book.plans.first.map { "\($0.name) · \(amount($0.cents)) ₽ · \($0.date.formatted(date: .numeric, time: .omitted))" } ?? "Платежей пока нет" }
                        label: { card { Label("Ближайший платёж", systemImage: "calendar") } }
                    if !answer.isEmpty { card { Text(answer) } }
                }
            }.frame(maxWidth: .infinity).padding(.top, 48)
        } else {
            if [.assets, .transactions, .contacts, .categories].contains(page) {
                TextField("Поиск", text: $query).padding(14).background(Color.fill.opacity(0.22), in: RoundedRectangle(cornerRadius: 9))
            }
            if !local && page != .assets { Text("Этот раздел пока доступен только в локальном режиме.") }
            else {
                switch page {
                case .assets:
                    let filtered = accounts.filter { matches($0.name) }
                    if filtered.isEmpty && !loading { hint("Счетов пока нет", .assets) }
                    ForEach([false, true], id: \.self) { debt in
                        let rows = filtered.filter { $0.liability == debt }
                        if !rows.isEmpty {
                            heading("assets", debt ? "Обязательства" : "Активы")
                            ForEach(rows) { row in
                                card { total(row.name, abs(row.currentValueRub) * (debt ? -1 : 1)) }
                            }
                        }
                    }
                case .transactions, .plans, .snapshots:
                    let rows = (page == .snapshots ? book.snapshots : page == .plans ? book.plans : book.actual.sorted { $0.date > $1.date })
                        .filter { matches($0.name + " " + $0.contact) }
                    if rows.isEmpty {
                        if page == .snapshots { hint("Нажмите +, чтобы сохранить итог текущего плана.", .plans) }
                        else if book.wallets.isEmpty { hint("Сначала добавьте счёт", .assets) }
                        else { card { Text(query.isEmpty ? "Нажмите +, чтобы добавить операцию" : "Ничего не найдено") } }
                    }
                    ForEach(rows) { item in
                        card {
                            VStack(spacing: 12) {
                                entryRow(item)
                                if item.planned {
                                    Button("Отметить выполненным") {
                                        if let i = book.entries.firstIndex(where: { $0.id == item.id }) {
                                            book.entries[i].planned = false
                                            book.entries[i].date = Date()
                                        }
                                    }.foregroundStyle(Color.accent)
                                }
                            }
                        }
                    }
                case .categories, .contacts: grouped(book.actual, contacts: page == .contacts)
                case .reports:
                    flow
                    heading("monthly-report", "По категориям", "за текущий месяц")
                    grouped(book.month)
                case .budgets:
                    if book.budgets.isEmpty { card { Text("Нажмите +, чтобы задать месячный лимит для категории.") } }
                    ForEach(book.budgets) { budget in
                        let spent = book.month.filter { $0.cents < 0 && $0.name.lowercased() == budget.name.lowercased() }.reduce(0) { $0 - $1.cents }
                        card {
                            VStack(alignment: .leading, spacing: 10) {
                                Text(budget.name)
                                ProgressView(value: Double(min(spent, budget.cents)), total: Double(budget.cents))
                                Text("\(amount(spent)) из \(amount(budget.cents)) ₽").foregroundStyle(spent > budget.cents ? Color.red : Color.muted)
                            }
                        }
                    }
                default: EmptyView()
                }
            }
        }
    }

    @EnvironmentObject private var session: SessionStore
    @State private var remote: [Account] = []
    @State private var loading = true
    @State private var error: String?
    @State private var expanded = false

    private func amount(_ cents: Int) -> String {
        let rubles = Decimal(abs(cents)) / 100
        return (cents < 0 ? "−" : "") + rubles.formatted(.number.locale(Locale(identifier: "ru_RU")).precision(.fractionLength(0...2)))
    }

    private func total(_ title: String, _ cents: Int) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.codec(14)).foregroundStyle(.white.opacity(0.55))
            Text(amount(cents)).font(.codec(16, .medium)).lineLimit(1).minimumScaleFactor(0.6)
        }.frame(maxWidth: .infinity, alignment: .leading)
    }

    private var summary: some View {
        let assets = accounts.filter { !$0.liability }.reduce(0) { $0 + abs($1.currentValueRub) }
        let debts = accounts.filter { $0.liability }.reduce(0) { $0 + abs($1.currentValueRub) }
        return VStack(spacing: 0) {
            Text(amount(assets - debts)).font(.codec(28, .semibold)).tracking(-0.6)
                .lineLimit(1).minimumScaleFactor(0.6).frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
                .padding(.horizontal, 24).padding(.vertical, 18).background(Color(rgb: 0x4B4197))
            HStack(spacing: 16) {
                total("Активы", assets)
                total("Обязательства", -debts)
            }.padding(.horizontal, 24).padding(.vertical, 18).background(Color(rgb: 0x14152F))
        }.clipShape(RoundedRectangle(cornerRadius: 10)).redacted(reason: loading ? .placeholder : [])
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Menu {
                    Button("Выйти", role: .destructive) { session.signOut() }
                } label: {
                    Text(session.userName.isEmpty ? "П" : session.userName.prefix(1).uppercased())
                        .font(.codec(16, .semibold)).frame(width: 44, height: 44)
                        .background(Color.fill.opacity(0.22), in: Circle())
                }.accessibilityLabel("Профиль")
                Text(session.userName.isEmpty ? "Профиль" : session.userName)
                    .font(.codec(22, .semibold)).tracking(-0.4).lineLimit(1)
                Spacer()
                if local && [.assets,.transactions,.plans,.budgets,.snapshots].contains(page) {
                    Button(action: add) {
                        Image(webIcon: "add").resizable().frame(width: 22,height: 22).frame(width: 36,height: 36)
                            .background(Color.accent,in: RoundedRectangle(cornerRadius: 9))
                    }.accessibilityLabel("Добавить")
                }
            }.padding(.top,16).padding(.bottom,8).padding(.horizontal,16)
            ScrollView {
                LazyVStack(alignment: .leading,spacing: 12) {
                    if page != .home && page != .assistant {
                        Text(page == .assets ? "Активы и обязательства" : page.rawValue).font(.codec(24,.semibold))
                    }
                    if let error {
                        Text(error).font(.codec(15)).foregroundStyle(Color(rgb: 0xFB4C4F))
                        Button("Повторить") { Task { await load() } }.foregroundStyle(Color.accent)
                    }
                    sectionContent
                }.padding(.horizontal,16).padding(.top,16).padding(.bottom,96).buttonStyle(.plain)
            }.id(page).scrollDismissesKeyboard(.interactively).refreshable { await load() }
        }
        .overlay(alignment: .bottom) { bar }
        .foregroundStyle(.white.opacity(0.95)).background(Color.black.ignoresSafeArea())
        .onAppear {
            guard !ready else { return }
            if local, let data = UserDefaults.standard.data(forKey: storageKey),
               let saved = try? JSONDecoder().decode(LocalBook.self,from: data) { book = saved }
            ready = true
        }
        .onChange(of: book) { _, value in
            if ready && local, let data = try? JSONEncoder().encode(value) {
                UserDefaults.standard.set(data,forKey: storageKey)
            }
        }
        .task { await load() }
        .fullScreenCover(isPresented: $tray) { SectionMenu(current: page,select: select) }
        .sheet(item: $editor) { target in AddEntry(page: target,book: $book) }
        .sheet(isPresented: $expanded) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    HStack {
                        Image(webIcon: "assets").resizable().frame(width: 36, height: 36)
                        Text("Активы и обязательства").font(.codec(20, .semibold))
                        Spacer()
                        Button { expanded = false } label: { Image(systemName: "xmark") }.accessibilityLabel("Закрыть")
                    }
                    if accounts.isEmpty { Text("Счетов пока нет") }
                    ForEach([false, true], id: \.self) { debt in
                        let rows = accounts.filter { $0.liability == debt }
                        if !rows.isEmpty {
                            total(debt ? "Обязательства" : "Активы", rows.reduce(0) { $0 + abs($1.currentValueRub) } * (debt ? -1 : 1))
                            ForEach(rows) { row in
                                HStack {
                                    Text(row.name)
                                    Spacer()
                                    Text(amount(abs(row.currentValueRub) * (debt ? -1 : 1))).lineLimit(1)
                                }.font(.codec(15)).padding(14).background(Color(rgb: 0x25243F), in: RoundedRectangle(cornerRadius: 10))
                            }
                        }
                    }
                }.padding(16).padding(.top, 12)
            }.presentationBackground(Color(rgb: 0x1C1B2E)).presentationDragIndicator(.visible)
        }
    }

    private func load() async {
        loading = true
        error = nil
        defer { loading = false }
        do { remote = try await session.accounts(baseURL: session.baseURL).filter { $0.active } }
        catch { self.error = error.localizedDescription }
    }
}

