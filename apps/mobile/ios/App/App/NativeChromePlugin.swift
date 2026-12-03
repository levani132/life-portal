import Capacitor
import UIKit

/// LP-73: the app's tab bar drawn by iOS itself (Liquid Glass on iOS 26, the system's blur
/// before), over the web view. The web app stays the source of truth: it describes the bar
/// (`setTabBar`: items, the open one, badges, hidden or compact, light or dark) and this draws it,
/// then sends the person's taps back (`tabBarTap`, `tabBarDoubleTap`, `tabBarLongPress`). So
/// tabs, names, icons and badges change with a web update; only how the bar is drawn needs an
/// app build. The web hides its own bar while this one is up (`components/native-tab-bar.tsx`).
///
/// Registered by `MainViewController.capacitorDidLoad()`.
@objc(NativeChromePlugin)
public class NativeChromePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NativeChromePlugin"
    public let jsName = "NativeChrome"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTabBar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "builtInBundle", returnType: CAPPluginReturnPromise),
    ]

    /// The id of the web-app copy built into this app (`public/lp-bundle.json`, written by
    /// `build-native-bundle.mjs`). A copy downloaded before this build is older than it: the web
    /// app compares the two and goes back to the built-in one (`lib/live-update.ts`).
    @objc func builtInBundle(_ call: CAPPluginCall) {
        guard let url = Bundle.main.url(forResource: "lp-bundle", withExtension: "json", subdirectory: "public"),
              let data = try? Data(contentsOf: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let id = json["id"] as? String else {
            call.resolve([:])
            return
        }
        call.resolve(["id": id])
    }

    private var bar: LpTabBar?

    @objc func setTabBar(_ call: CAPPluginCall) {
        let items = (call.getArray("items", JSObject.self) ?? []).compactMap(LpTabItem.init)
        let hidden = call.getBool("hidden") ?? false
        let compact = call.getBool("compact") ?? false
        let dark = call.getBool("dark")
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let host = self.bridge?.viewController?.view else {
                call.resolve()
                return
            }
            let bar = self.bar ?? self.makeBar(in: host)
            bar.update(items: items, hidden: hidden, compact: compact, dark: dark)
            call.resolve()
        }
    }

    private func makeBar(in host: UIView) -> LpTabBar {
        let bar = LpTabBar()
        bar.onTap = { [weak self] id in self?.notifyListeners("tabBarTap", data: ["id": id]) }
        bar.onDoubleTap = { [weak self] id in self?.notifyListeners("tabBarDoubleTap", data: ["id": id]) }
        bar.onLongPress = { [weak self] id, frame in
            guard let self = self else { return }
            // In the web view's own coordinates, which are CSS pixels.
            let rect = self.bridge?.webView.map { frame.isNull ? frame : bar.convert(frame, to: $0) } ?? frame
            self.notifyListeners("tabBarLongPress", data: [
                "id": id, "x": rect.origin.x, "y": rect.origin.y, "width": rect.size.width, "height": rect.size.height,
            ])
        }
        bar.translatesAutoresizingMaskIntoConstraints = false
        host.addSubview(bar)
        NSLayoutConstraint.activate([
            bar.leadingAnchor.constraint(equalTo: host.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: host.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: host.bottomAnchor),
        ])
        self.bar = bar
        return bar
    }
}

/// One cell of the bar, as the web describes it.
struct LpTabItem {
    let id: String
    let title: String
    /// An SF Symbol name; `symbolSelected` while open.
    let symbol: String
    let symbolSelected: String?
    /// `tab` opens a screen and can be the open one; `action` (the centre camera) never is.
    let kind: String
    let selected: Bool
    let badge: String?
    /// A picture in place of the symbol (the profile photo), loaded once per address.
    let image: String?
    let label: String

    init?(_ object: JSObject) {
        guard let id = object["id"] as? String, let symbol = object["symbol"] as? String else { return nil }
        self.id = id
        self.title = object["title"] as? String ?? ""
        self.symbol = symbol
        self.symbolSelected = object["symbolSelected"] as? String
        self.kind = object["kind"] as? String ?? "tab"
        self.selected = object["selected"] as? Bool ?? false
        let badge = object["badge"] as? String
        self.badge = (badge?.isEmpty ?? true) ? nil : badge
        let image = object["image"] as? String
        self.image = (image?.isEmpty ?? true) ? nil : image
        self.label = object["label"] as? String ?? self.title
    }
}

/// The floating capsule and its cells.
final class LpTabBar: UIView {
    var onTap: ((String) -> Void)?
    var onDoubleTap: ((String) -> Void)?
    var onLongPress: ((String, CGRect) -> Void)?

    private let capsule: UIVisualEffectView
    private let stack = UIStackView()
    private let pill = UIView()
    private var cells: [LpTabCell] = []
    private var items: [LpTabItem] = []
    private var heightConstraint: NSLayoutConstraint!
    private var hiddenByWeb = false
    private var hiddenByKeyboard = false
    private var lastTap: (id: String, at: Date)?

    private static let fullHeight: CGFloat = 64
    private static let compactHeight: CGFloat = 52

    override init(frame: CGRect) {
        if #available(iOS 26.0, *) {
            let glass = UIGlassEffect()
            glass.isInteractive = true
            capsule = UIVisualEffectView(effect: glass)
        } else {
            capsule = UIVisualEffectView(effect: UIBlurEffect(style: .systemChromeMaterial))
        }
        super.init(frame: frame)
        backgroundColor = .clear

        capsule.translatesAutoresizingMaskIntoConstraints = false
        capsule.clipsToBounds = true
        capsule.layer.cornerCurve = .continuous
        addSubview(capsule)

        pill.backgroundColor = UIColor.label.withAlphaComponent(0.09)
        pill.layer.cornerCurve = .continuous
        pill.isUserInteractionEnabled = false
        capsule.contentView.addSubview(pill)

        stack.axis = .horizontal
        stack.distribution = .fillEqually
        stack.translatesAutoresizingMaskIntoConstraints = false
        capsule.contentView.addSubview(stack)

        heightConstraint = capsule.heightAnchor.constraint(equalToConstant: Self.fullHeight)
        let width = capsule.widthAnchor.constraint(equalTo: widthAnchor, constant: -24)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            capsule.topAnchor.constraint(equalTo: topAnchor),
            capsule.centerXAnchor.constraint(equalTo: centerXAnchor),
            width,
            capsule.widthAnchor.constraint(lessThanOrEqualToConstant: 448),
            heightConstraint,
            // Above the home indicator, as the web bar sits (at least 8 points from the edge).
            capsule.bottomAnchor.constraint(lessThanOrEqualTo: safeAreaLayoutGuide.bottomAnchor, constant: 0),
            capsule.bottomAnchor.constraint(lessThanOrEqualTo: bottomAnchor, constant: -8),
            stack.topAnchor.constraint(equalTo: capsule.contentView.topAnchor, constant: 6),
            stack.bottomAnchor.constraint(equalTo: capsule.contentView.bottomAnchor, constant: -6),
            stack.leadingAnchor.constraint(equalTo: capsule.contentView.leadingAnchor, constant: 6),
            stack.trailingAnchor.constraint(equalTo: capsule.contentView.trailingAnchor, constant: -6),
        ])
        let hug = capsule.bottomAnchor.constraint(equalTo: safeAreaLayoutGuide.bottomAnchor)
        hug.priority = .defaultLow
        hug.isActive = true

        NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillShow), name: UIResponder.keyboardWillShowNotification, object: nil)
        NotificationCenter.default.addObserver(self, selector: #selector(keyboardWillHide), name: UIResponder.keyboardWillHideNotification, object: nil)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    /// Only the capsule takes touches; the band beside and below it lets them through to the page.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard !isHidden, alpha > 0.01 else { return nil }
        let inside = capsule.convert(point, from: self)
        return capsule.bounds.contains(inside) ? super.hitTest(point, with: event) : nil
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        capsule.layer.cornerRadius = capsule.bounds.height / 2
        placePill(animated: false)
    }

    func update(items: [LpTabItem], hidden: Bool, compact: Bool, dark: Bool?) {
        if let dark = dark { overrideUserInterfaceStyle = dark ? .dark : .light }
        hiddenByWeb = hidden
        applyVisibility()

        if items.map(\.id) != self.items.map(\.id) {
            cells.forEach { $0.removeFromSuperview() }
            cells = items.map { item in
                let cell = LpTabCell()
                cell.addTarget(self, action: #selector(cellTapped(_:)), for: .touchUpInside)
                let hold = UILongPressGestureRecognizer(target: self, action: #selector(cellHeld(_:)))
                hold.minimumPressDuration = 0.5
                cell.addGestureRecognizer(hold)
                stack.addArrangedSubview(cell)
                return cell
            }
        }
        self.items = items
        for (cell, item) in zip(cells, items) { cell.show(item, compact: compact) }

        let height = compact ? Self.compactHeight : Self.fullHeight
        if heightConstraint.constant != height {
            heightConstraint.constant = height
            UIView.animate(withDuration: 0.25, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
                self.layoutIfNeeded()
            }
        }
        placePill(animated: true)
    }

    private func placePill(animated: Bool) {
        guard let index = items.firstIndex(where: { $0.selected && $0.kind == "tab" }), index < cells.count else {
            pill.alpha = 0
            return
        }
        let cell = cells[index]
        stack.layoutIfNeeded()
        let frame = cell.convert(cell.bounds, to: capsule.contentView)
        let change = {
            self.pill.alpha = 1
            self.pill.frame = frame
            self.pill.layer.cornerRadius = frame.height / 2
        }
        if animated && pill.alpha > 0 {
            UIView.animate(withDuration: 0.35, delay: 0, usingSpringWithDamping: 0.82, initialSpringVelocity: 0, options: [.beginFromCurrentState], animations: change)
        } else {
            change()
        }
    }

    private func applyVisibility() {
        let hide = hiddenByWeb || hiddenByKeyboard
        UIView.animate(withDuration: 0.2, delay: 0, options: [.beginFromCurrentState]) {
            self.alpha = hide ? 0 : 1
            self.transform = hide ? CGAffineTransform(translationX: 0, y: 24) : .identity
        }
    }

    @objc private func keyboardWillShow() {
        hiddenByKeyboard = true
        applyVisibility()
    }

    @objc private func keyboardWillHide() {
        hiddenByKeyboard = false
        applyVisibility()
    }

    @objc private func cellTapped(_ cell: LpTabCell) {
        guard let index = cells.firstIndex(of: cell), index < items.count else { return }
        let id = items[index].id
        let now = Date()
        // A second tap on the same cell within a moment is a double tap; the first already opened it.
        if let last = lastTap, last.id == id, now.timeIntervalSince(last.at) < 0.35 {
            lastTap = nil
            onDoubleTap?(id)
            return
        }
        lastTap = (id, now)
        UISelectionFeedbackGenerator().selectionChanged()
        onTap?(id)
    }

    @objc private func cellHeld(_ gesture: UILongPressGestureRecognizer) {
        guard gesture.state == .began, let cell = gesture.view as? LpTabCell,
              let index = cells.firstIndex(of: cell), index < items.count else { return }
        // The touch that ends a long press must not also open the tab.
        cell.cancelTracking(with: nil)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        onLongPress?(items[index].id, cell.convert(cell.bounds, to: self))
    }
}

/// One cell: a symbol or a photo, the name under it, a badge; or the round centre button.
final class LpTabCell: UIControl {
    private let icon = UIImageView()
    private let title = UILabel()
    private let badge = UILabel()
    private let action = UIView()
    private let column = UIStackView()
    private var imageAddress: String?
    private static var images: [String: UIImage] = [:]

    override init(frame: CGRect) {
        super.init(frame: frame)
        icon.contentMode = .scaleAspectFit
        icon.tintColor = .secondaryLabel
        icon.translatesAutoresizingMaskIntoConstraints = false
        icon.clipsToBounds = true
        NSLayoutConstraint.activate([icon.widthAnchor.constraint(equalToConstant: 24), icon.heightAnchor.constraint(equalToConstant: 24)])

        title.font = .systemFont(ofSize: 10, weight: .medium)
        title.textColor = .secondaryLabel

        column.axis = .vertical
        column.alignment = .center
        column.spacing = 2
        column.isUserInteractionEnabled = false
        column.translatesAutoresizingMaskIntoConstraints = false
        column.addArrangedSubview(icon)
        column.addArrangedSubview(title)
        addSubview(column)

        action.backgroundColor = .label
        action.layer.cornerRadius = 20
        action.isUserInteractionEnabled = false
        action.translatesAutoresizingMaskIntoConstraints = false
        addSubview(action)

        badge.font = .systemFont(ofSize: 10, weight: .semibold)
        badge.textColor = .white
        badge.backgroundColor = .systemBlue
        badge.textAlignment = .center
        badge.layer.cornerRadius = 8
        badge.clipsToBounds = true
        badge.translatesAutoresizingMaskIntoConstraints = false
        addSubview(badge)

        NSLayoutConstraint.activate([
            column.centerXAnchor.constraint(equalTo: centerXAnchor),
            column.centerYAnchor.constraint(equalTo: centerYAnchor),
            action.centerXAnchor.constraint(equalTo: centerXAnchor),
            action.centerYAnchor.constraint(equalTo: centerYAnchor),
            action.widthAnchor.constraint(equalToConstant: 40),
            action.heightAnchor.constraint(equalToConstant: 40),
            badge.leadingAnchor.constraint(equalTo: centerXAnchor, constant: 6),
            badge.topAnchor.constraint(equalTo: topAnchor, constant: 2),
            badge.heightAnchor.constraint(equalToConstant: 16),
            badge.widthAnchor.constraint(greaterThanOrEqualToConstant: 16),
        ])
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override var isHighlighted: Bool {
        didSet {
            // The icon dips under the finger and springs back, as the web bar's did.
            UIView.animate(withDuration: 0.2, delay: 0, usingSpringWithDamping: 0.5, initialSpringVelocity: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
                let scale: CGFloat = self.isHighlighted ? 0.84 : 1
                self.column.transform = CGAffineTransform(scaleX: scale, y: scale)
                self.action.transform = CGAffineTransform(scaleX: scale, y: scale)
            }
        }
    }

    func show(_ item: LpTabItem, compact: Bool) {
        accessibilityLabel = item.label
        accessibilityTraits = item.selected ? [.button, .selected] : [.button]
        isAccessibilityElement = true

        let isAction = item.kind == "action"
        action.isHidden = !isAction
        column.isHidden = false
        title.text = item.title
        title.isHidden = isAction || compact || item.title.isEmpty
        title.textColor = item.selected ? .label : .secondaryLabel

        let weight: UIImage.SymbolWeight = item.selected ? .semibold : .regular
        let config = UIImage.SymbolConfiguration(pointSize: isAction ? 20 : 19, weight: isAction ? .bold : weight)
        let name = item.selected ? (item.symbolSelected ?? item.symbol) : item.symbol
        if isAction {
            icon.image = UIImage(systemName: name, withConfiguration: config)
            icon.tintColor = .systemBackground
            icon.layer.cornerRadius = 0
            bringSubviewToFront(column)
        } else if let address = item.image {
            icon.tintColor = item.selected ? .label : .secondaryLabel
            icon.layer.cornerRadius = 12
            icon.layer.borderWidth = item.selected ? 2 : 0
            icon.layer.borderColor = UIColor.label.cgColor
            showPicture(address, fallback: UIImage(systemName: name, withConfiguration: config))
        } else {
            imageAddress = nil
            icon.layer.cornerRadius = 0
            icon.layer.borderWidth = 0
            icon.image = UIImage(systemName: name, withConfiguration: config)
            icon.tintColor = item.selected ? .label : .secondaryLabel
        }

        badge.text = item.badge.map { " \($0) " }
        badge.isHidden = item.badge == nil
        bringSubviewToFront(badge)
    }

    private func showPicture(_ address: String, fallback: UIImage?) {
        // The same photo under a newly signed address is the same photo: key by path, not query.
        let key = address.components(separatedBy: "?").first ?? address
        if imageAddress == key, icon.image != nil { return }
        imageAddress = key
        if let cached = Self.images[key] {
            icon.image = cached
            return
        }
        icon.image = fallback
        guard let url = URL(string: address) else { return }
        URLSession.shared.dataTask(with: url) { [weak self] data, _, _ in
            guard let data = data, let image = UIImage(data: data) else { return }
            DispatchQueue.main.async {
                Self.images[key] = image
                if self?.imageAddress == key { self?.icon.image = image }
            }
        }.resume()
    }
}
