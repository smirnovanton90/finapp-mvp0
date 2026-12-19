import Foundation
import Combine

struct AuthResponse: Decodable {
    let accessToken: String
    struct User: Decodable { let name: String? }
    let user: User?
    enum CodingKeys: String, CodingKey { case accessToken = "access_token", user }
}

struct Account: Decodable, Identifiable {
    let id: Int
    let kind: String
    let name: String
    let typeCode, cardKind, closedAt, archivedAt: String?
    let cardAccountID, balance: Int?
    let currentValueRub: Int

    var active: Bool {
        archivedAt == nil && closedAt == nil && !(typeCode == "bank_card" && cardAccountID != nil)
    }

    var liability: Bool {
        if typeCode == "bank_card" && cardKind != "CREDIT" { return false }
        if typeCode == "bank_card" || typeCode == "counterparty_settlements" {
            return (balance ?? currentValueRub) < 0
        }
        return kind == "LIABILITY"
    }

    enum CodingKeys: String, CodingKey {
        case id, kind, name
        case typeCode = "type_code", cardKind = "card_kind", cardAccountID = "card_account_id"
        case archivedAt = "archived_at", closedAt = "closed_at", balance = "balance_currency_cents"
        case currentValueRub = "current_value_rub"
    }
}

@MainActor
final class SessionStore: ObservableObject {
    static let shared = SessionStore()

    @Published var token: String? = UserDefaults.standard.string(forKey: "finatik.accessToken")
    @Published var userName = UserDefaults.standard.string(forKey: "finatik.userName") ?? ""
    @Published var baseURL = UserDefaults.standard.string(forKey: "finatik.baseURL") ?? "http://localhost:8000"

    func signIn(login: String, password: String, baseURL: String, register: Bool = false) async throws {
        self.baseURL = baseURL
        UserDefaults.standard.set(baseURL, forKey: "finatik.baseURL")
        let response: AuthResponse = try await request(
            path: register ? "/auth/register" : "/auth/login", baseURL: baseURL, token: nil,
            method: "POST", body: ["login": login, "password": password]
        )
        token = response.accessToken
        userName = response.user?.name ?? login
        UserDefaults.standard.set(userName, forKey: "finatik.userName")
        UserDefaults.standard.set(response.accessToken, forKey: "finatik.accessToken")
    }

    func signOut() {
        token = nil
        userName = ""
        UserDefaults.standard.removeObject(forKey: "finatik.userName")
        UserDefaults.standard.removeObject(forKey: "finatik.accessToken")
    }

    func accounts(baseURL: String) async throws -> [Account] {
        try await request(path: "/items", baseURL: baseURL, token: token)
    }

    private func request<T: Decodable>(path: String, baseURL: String, token: String?, method: String = "GET", body: [String: String]? = nil) async throws -> T {
        guard let root = URL(string: baseURL), let url = URL(string: path, relativeTo: root) else {
            throw APIError.message("Проверьте адрес сервера")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        if let body { request.httpBody = try JSONSerialization.data(withJSONObject: body) }
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw APIError.message("Нет ответа от сервера") }
        guard (200..<300).contains(http.statusCode) else {
            let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
            throw APIError.message(detail ?? (http.statusCode == 401 ? "Неверный логин или пароль" : "Ошибка сервера (\(http.statusCode))"))
        }
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw APIError.message("Сервер вернул данные в неожиданном формате") }
    }
}

enum APIError: LocalizedError {
    case message(String)
    var errorDescription: String? { if case let .message(value) = self { return value }; return nil }
}
