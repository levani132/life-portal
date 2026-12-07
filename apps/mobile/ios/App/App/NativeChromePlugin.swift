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
        CAPPluginMethod(name: "setTabSwipe", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setButtons", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "showActions", returnType: CAPPluginReturnPromise),
    ]

    /// LP-256: the phone was shaken (MainViewController hears it): the web opens "Report a problem".
    override public func load() {
        NotificationCenter.default.addObserver(forName: .lpShake, object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("shake", data: [:])
        }
    }

    /// An iOS action sheet (the "…" menus): `items` [{id, label, destructive, checked, disabled}],
    /// an optional `title`. Resolves `{id}` for the choice, `{}` when cancelled.
    @objc func showActions(_ call: CAPPluginCall) {
        let items = call.getArray("items", JSObject.self) ?? []
        let title = call.getString("title")
        // The button that opened it, in the web view's points: iOS 26 shows the sheet as a popover
        // pointing at it, on iPhone too. Without one, the bottom middle (older pages).
        let anchor: CGRect? = call.getDouble("width").map { width in
            CGRect(x: call.getDouble("x") ?? 0, y: call.getDouble("y") ?? 0, width: max(width, 1), height: max(call.getDouble("height") ?? 1, 1))
        }
        DispatchQueue.main.async { [weak self] in
            guard var presenter = self?.bridge?.viewController else {
                call.resolve([:])
                return
            }
            while let shown = presenter.presentedViewController { presenter = shown }
            let sheet = UIAlertController(title: title, message: nil, preferredStyle: .actionSheet)
            for item in items {
                guard let id = item["id"] as? String, let label = item["label"] as? String else { continue }
                let destructive = item["destructive"] as? Bool ?? false
                let action = UIAlertAction(title: label, style: destructive ? .destructive : .default) { _ in
                    call.resolve(["id": id])
                }
                if item["checked"] as? Bool == true { action.setValue(true, forKey: "checked") }
                action.isEnabled = !(item["disabled"] as? Bool ?? false)
                sheet.addAction(action)
            }
            sheet.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in call.resolve([:]) })
            // An iPad shows it as a popover, which needs a place.
            if let popover = sheet.popoverPresentationController {
                if let anchor, let webView = self?.bridge?.webView {
                    popover.sourceView = webView
                    popover.sourceRect = anchor
                } else {
                    popover.sourceView = presenter.view
                    popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.maxY - 80, width: 1, height: 1)
                }
            }
            presenter.present(sheet, animated: true)
        }
    }

    private var buttons: LpButtonLayer?

    /// Glass buttons over the web page (the header's back arrow and bell): each at the place the
    /// web gives (`x`, `y`, `width`, `height` in the web view's points, sent again as the header
    /// slides), with an SF Symbol, a label for VoiceOver and an optional badge. A tap comes back as
    /// `buttonTap`. An empty list removes them.
    @objc func setButtons(_ call: CAPPluginCall) {
        let specs = (call.getArray("buttons", JSObject.self) ?? []).compactMap(LpButtonSpec.init)
        let hidden = call.getBool("hidden") ?? false
        let dark = call.getBool("dark")
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let host = self.bridge?.viewController?.view else {
                call.resolve()
                return
            }
            let layer = self.buttons ?? self.makeButtons(in: host)
            layer.update(specs, hidden: hidden, dark: dark)
            call.resolve()
        }
    }

    private func makeButtons(in host: UIView) -> LpButtonLayer {
        let layer = LpButtonLayer(frame: host.bounds)
        layer.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        layer.onTap = { [weak self] id in self?.notifyListeners("buttonTap", data: ["id": id]) }
        // Under the tab bar, if there is one, above the page.
        if let bar = self.bar { host.insertSubview(layer, belowSubview: bar) } else { host.addSubview(layer) }
        self.buttons = layer
        return layer
    }

    /// A swipe between tabs in progress: `progress` from -1 (the previous tab) to 1 (the next),
    /// absent when it ends. With `duration` the pill eases there (the swipe settling); without,
    /// it follows the finger. The same numbers move the web bar's pill (`--tab-swipe`).
    @objc func setTabSwipe(_ call: CAPPluginCall) {
        let progress = call.getDouble("progress")
        let duration = call.getDouble("duration") ?? 0
        DispatchQueue.main.async { [weak self] in
            self?.bar?.swipe(progress.map { CGFloat($0) }, duration: duration)
            call.resolve()
        }
    }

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
        let style = LpTabStyle(call.getObject("style") ?? [:])
        DispatchQueue.main.async { [weak self] in
            guard let self = self, let host = self.bridge?.viewController?.view else {
                call.resolve()
                return
            }
            let bar = self.bar ?? self.makeBar(in: host)
            bar.update(items: items, hidden: hidden, compact: compact, dark: dark, style: style)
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

/// How the bar looks, as the web chooses it (`NATIVE_TAB_STYLE` in `native-tab-bar.tsx`): sizes in
/// points (CSS pixels), colours as `#rrggbb`. Everything has a default, so an older web app still
/// gets a sensible bar.
struct LpTabStyle {
    /// `selected`: only the open tab shows its name (the web bar's way); `all`; `none`.
    var labels = "selected"
    var maxWidth: CGFloat = 448
    var compactMaxWidth: CGFloat = 272
    var height: CGFloat = 64
    var compactHeight: CGFloat = 52
    var actionSize: CGFloat = 40
    var actionCompactScale: CGFloat = 0.8
    var actionColor: UIColor?
    var actionIconColor: UIColor?
    var pillColor: UIColor?

    init(_ object: JSObject) {
        labels = object["labels"] as? String ?? labels
        maxWidth = LpTabStyle.number(object["maxWidth"]) ?? maxWidth
        compactMaxWidth = LpTabStyle.number(object["compactMaxWidth"]) ?? compactMaxWidth
        height = LpTabStyle.number(object["height"]) ?? height
        compactHeight = LpTabStyle.number(object["compactHeight"]) ?? compactHeight
        actionSize = LpTabStyle.number(object["actionSize"]) ?? actionSize
        actionCompactScale = LpTabStyle.number(object["actionCompactScale"]) ?? actionCompactScale
        actionColor = LpTabStyle.color(object["actionColor"])
        actionIconColor = LpTabStyle.color(object["actionIconColor"])
        pillColor = LpTabStyle.color(object["pillColor"])
    }

    private static func number(_ value: JSValue?) -> CGFloat? {
        if let number = value as? NSNumber { return CGFloat(truncating: number) }
        if let double = value as? Double { return CGFloat(double) }
        if let int = value as? Int { return CGFloat(int) }
        return nil
    }

    /// `#rrggbb` or `#rrggbbaa`.
    static func color(_ value: JSValue?) -> UIColor? {
        guard var hex = value as? String, hex.hasPrefix("#") else { return nil }
        hex.removeFirst()
        guard hex.count == 6 || hex.count == 8, let raw = UInt64(hex, radix: 16) else { return nil }
        let rgba = hex.count == 6 ? (raw << 8) | 0xff : raw
        return UIColor(
            red: CGFloat((rgba >> 24) & 0xff) / 255,
            green: CGFloat((rgba >> 16) & 0xff) / 255,
            blue: CGFloat((rgba >> 8) & 0xff) / 255,
            alpha: CGFloat(rgba & 0xff) / 255
        )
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
    private var maxWidthConstraint: NSLayoutConstraint!
    private var hiddenByWeb = false
    private var hiddenByKeyboard = false
    private var lastTap: (id: String, at: Date)?
    private var swipeProgress: CGFloat?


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

        heightConstraint = capsule.heightAnchor.constraint(equalToConstant: 64)
        maxWidthConstraint = capsule.widthAnchor.constraint(lessThanOrEqualToConstant: 448)
        let width = capsule.widthAnchor.constraint(equalTo: widthAnchor, constant: -24)
        width.priority = .defaultHigh
        NSLayoutConstraint.activate([
            capsule.topAnchor.constraint(equalTo: topAnchor),
            capsule.centerXAnchor.constraint(equalTo: centerXAnchor),
            width,
            maxWidthConstraint,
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

    func update(items: [LpTabItem], hidden: Bool, compact: Bool, dark: Bool?, style: LpTabStyle) {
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
        let firstShow = self.items.isEmpty
        let wasOpen = self.items.firstIndex(where: { $0.selected && $0.kind == "tab" })
        self.items = items
        // Another tab is open now: a swipe that led here is over.
        if items.firstIndex(where: { $0.selected && $0.kind == "tab" }) != wasOpen { swipeProgress = nil }
        if let pillColor = style.pillColor { pill.backgroundColor = pillColor }

        let height = compact ? style.compactHeight : style.height
        let width = compact ? style.compactMaxWidth : style.maxWidth
        let resize = heightConstraint.constant != height || maxWidthConstraint.constant != width
        heightConstraint.constant = height
        maxWidthConstraint.constant = width
        let change = {
            // Names unfold under the icon and fold away, as on the web bar.
            for (cell, item) in zip(self.cells, items) { cell.show(item, compact: compact, style: style) }
            self.layoutIfNeeded()
            self.placePill(animated: false)
        }
        if firstShow {
            change()
        } else {
            // The web bar's spring (cubic-bezier 0.3, 1.2, 0.5, 1 over 340 ms), near enough.
            UIView.animate(withDuration: resize ? 0.34 : 0.25, delay: 0, usingSpringWithDamping: 0.85, initialSpringVelocity: 0, options: [.beginFromCurrentState, .allowUserInteraction], animations: change)
        }
    }

    func swipe(_ progress: CGFloat?, duration: Double) {
        // The end of a swipe moves nothing: the pill is already where it belongs (back at 0, or on
        // the next tab, which `update` is about to make the open one, in whichever order the two
        // messages arrive).
        guard let progress = progress else {
            swipeProgress = nil
            return
        }
        swipeProgress = max(-1, min(1, progress))
        if duration > 0 {
            // The swipe settling: the web eases with cubic-bezier(0.2, 0.8, 0.2, 1).
            UIView.animate(withDuration: duration, delay: 0, options: [.beginFromCurrentState, .curveEaseOut, .allowUserInteraction]) {
                self.placePill(animated: false)
            }
        } else {
            placePill(animated: false)
        }
    }

    /// The open tab's cell, and the tab cells either side of it (the centre button is skipped, so
    /// the pill travels two cells over it, as on the web bar).
    private func neighbours(of index: Int, step: Int) -> Int? {
        var other = index + step
        while other >= 0 && other < items.count {
            if items[other].kind == "tab" { return other }
            other += step
        }
        return nil
    }

    private func placePill(animated: Bool) {
        guard let index = items.firstIndex(where: { $0.selected && $0.kind == "tab" }), index < cells.count else {
            pill.alpha = 0
            return
        }
        let cell = cells[index]
        stack.layoutIfNeeded()
        var frame = cell.convert(cell.bounds, to: capsule.contentView)
        if let progress = swipeProgress, progress != 0,
           let target = neighbours(of: index, step: progress > 0 ? 1 : -1), target < cells.count {
            let to = cells[target].convert(cells[target].bounds, to: capsule.contentView)
            let amount = abs(progress)
            // Like a drop being moved: a little longer and flatter half-way, its shape again on arrival.
            let bump = 4 * amount * (1 - amount)
            let longer = frame.width * 0.12 * bump
            let flatter = 3 * bump
            frame = CGRect(
                x: frame.minX + (to.minX - frame.minX) * amount - longer / 2,
                y: frame.minY + flatter,
                width: frame.width + longer,
                height: frame.height - 2 * flatter
            )
        }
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
    private var actionScale: CGFloat = 1
    private var actionSizeConstraints: [NSLayoutConstraint] = []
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

            // On the icon's top-right corner, so it moves with the icon when the tab's name shows
            // under it (the open tab) and back down when it goes.
            badge.leadingAnchor.constraint(equalTo: icon.centerXAnchor, constant: 6),
            badge.centerYAnchor.constraint(equalTo: icon.topAnchor, constant: 2),
            badge.heightAnchor.constraint(equalToConstant: 16),
            badge.widthAnchor.constraint(greaterThanOrEqualToConstant: 16),
        ])
        actionSizeConstraints = [action.widthAnchor.constraint(equalToConstant: 40), action.heightAnchor.constraint(equalToConstant: 40)]
        NSLayoutConstraint.activate(actionSizeConstraints)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    override var isHighlighted: Bool {
        didSet {
            // The icon dips under the finger and springs back, as the web bar's did.
            UIView.animate(withDuration: 0.2, delay: 0, usingSpringWithDamping: 0.5, initialSpringVelocity: 0, options: [.beginFromCurrentState, .allowUserInteraction]) {
                let scale: CGFloat = self.isHighlighted ? 0.84 : 1
                self.column.transform = CGAffineTransform(scaleX: scale * (self.action.isHidden ? 1 : self.actionScale), y: scale * (self.action.isHidden ? 1 : self.actionScale))
                self.action.transform = CGAffineTransform(scaleX: scale * self.actionScale, y: scale * self.actionScale)
            }
        }
    }

    private func setHidden(_ view: UIView, _ hidden: Bool) {
        if view.isHidden != hidden { view.isHidden = hidden }
    }

    func show(_ item: LpTabItem, compact: Bool, style: LpTabStyle) {
        accessibilityLabel = item.label
        accessibilityTraits = item.selected ? [.button, .selected] : [.button]
        isAccessibilityElement = true

        let isAction = item.kind == "action"
        // Set `isHidden` only when it changes: inside an animation, UIKit counts a stack view's
        // repeated `isHidden = true` and needs as many `false`, so a label hidden while scrolling
        // stayed hidden for good (owner, 2026-12-03).
        setHidden(action, !isAction)
        setHidden(column, false)
        title.text = item.title
        let showTitle: Bool
        switch style.labels {
        case "all": showTitle = true
        case "none": showTitle = false
        default: showTitle = item.selected
        }
        let hideTitle = isAction || compact || item.title.isEmpty || !showTitle
        setHidden(title, hideTitle)
        title.alpha = hideTitle ? 0 : 1

        actionSizeConstraints.forEach { $0.constant = style.actionSize }
        action.layer.cornerRadius = style.actionSize / 2
        actionScale = isAction && compact ? style.actionCompactScale : 1
        action.transform = CGAffineTransform(scaleX: actionScale, y: actionScale)
        column.transform = isAction ? CGAffineTransform(scaleX: actionScale, y: actionScale) : .identity
        title.textColor = item.selected ? .label : .secondaryLabel

        let weight: UIImage.SymbolWeight = item.selected ? .semibold : .regular
        let config = UIImage.SymbolConfiguration(pointSize: isAction ? 20 : 19, weight: isAction ? .bold : weight)
        let name = item.selected ? (item.symbolSelected ?? item.symbol) : item.symbol
        if isAction {
            // Fixed colours from the theme, drawn as they are: inside the glass a template
            // image takes on the colours behind the bar (the plus turned orange over a photo).
            let fill = style.actionColor ?? UIColor.label
            let mark = style.actionIconColor ?? UIColor.systemBackground
            action.backgroundColor = fill
            icon.image = UIImage(systemName: name, withConfiguration: config)?.withTintColor(mark, renderingMode: .alwaysOriginal)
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
        setHidden(badge, item.badge == nil)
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


/// One glass button, as the web places it.
struct LpButtonSpec {
    let id: String
    let symbol: String
    let label: String
    let frame: CGRect
    let badge: String?
    /// Text beside the symbol (the camera's "Search"): the button then takes the web's width.
    let title: String?
    /// Always dark glass (over the camera), whatever the theme.
    let dark: Bool
    let disabled: Bool

    init?(_ object: JSObject) {
        func number(_ key: String) -> CGFloat? {
            if let value = object[key] as? NSNumber { return CGFloat(truncating: value) }
            return nil
        }
        guard let id = object["id"] as? String, let symbol = object["symbol"] as? String,
              let x = number("x"), let y = number("y"), let width = number("width"), let height = number("height") else { return nil }
        self.id = id
        self.symbol = symbol
        self.label = object["label"] as? String ?? id
        self.frame = CGRect(x: x, y: y, width: width, height: height)
        let badge = object["badge"] as? String
        self.badge = (badge?.isEmpty ?? true) ? nil : badge
        let title = object["title"] as? String
        self.title = (title?.isEmpty ?? true) ? nil : title
        self.dark = object["dark"] as? Bool ?? false
        self.disabled = object["disabled"] as? Bool ?? false
    }
}

/// A see-through layer over the page holding the glass buttons; touches anywhere else pass through.
final class LpButtonLayer: UIView {
    var onTap: ((String) -> Void)?
    /// `glass` on iOS 26: the button's own piece of interactive glass, inside `container`.
    private var views: [String: (button: UIButton, badge: UILabel, glass: UIVisualEffectView?)] = [:]
    /// iOS 26: every button's glass sits in one container, so buttons near each other flow into one
    /// another while one is pressed and dragged, and each stretches toward the finger, as in the
    /// system's own apps and Instagram (owner, 2026-12-07). Before iOS 26 the buttons stand alone.
    private let container: UIVisualEffectView?

    override init(frame: CGRect) {
        if #available(iOS 26.0, *) {
            let effect = UIGlassContainerEffect()
            // Below the 8 pt the web leaves between neighbours: apart at rest, flowing together once
            // one grows under a finger and is dragged toward the other.
            effect.spacing = 6
            container = UIVisualEffectView(effect: effect)
        } else {
            container = nil
        }
        super.init(frame: frame)
        backgroundColor = .clear
        if let container {
            container.frame = bounds
            container.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            addSubview(container)
        }
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) is not used")
    }

    /// Only the buttons take touches; everything between them goes to the page.
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        guard !isHidden, alpha > 0.01 else { return nil }
        for (button, _, glass) in views.values {
            let shown = glass ?? button
            guard !shown.isHidden, shown.convert(shown.bounds, to: self).contains(point) else { continue }
            return button
        }
        return nil
    }

    func update(_ specs: [LpButtonSpec], hidden: Bool, dark: Bool?) {
        if let dark = dark { overrideUserInterfaceStyle = dark ? .dark : .light }
        UIView.animate(withDuration: 0.2, delay: 0, options: [.beginFromCurrentState]) {
            self.alpha = hidden ? 0 : 1
        }
        let wanted = Set(specs.map(\.id))
        for (id, view) in views where !wanted.contains(id) {
            (view.glass ?? view.button).removeFromSuperview()
            view.badge.removeFromSuperview()
            views[id] = nil
        }
        for spec in specs {
            let view = views[spec.id] ?? make(spec.id)
            // A symbol alone: a square of the smaller side, centred where the web put it (round).
            // With text: the web's own width, a capsule.
            let side = min(spec.frame.width, spec.frame.height)
            let rect = spec.title == nil
                ? CGRect(x: spec.frame.midX - side / 2, y: spec.frame.midY - side / 2, width: side, height: side)
                : spec.frame
            if let glass = view.glass {
                glass.frame = rect
                glass.layer.cornerRadius = rect.height / 2
                view.button.frame = glass.bounds
            } else {
                view.button.frame = rect
            }
            var config = view.button.configuration ?? Self.baseConfiguration()
            config.image = UIImage(systemName: spec.symbol, withConfiguration: UIImage.SymbolConfiguration(pointSize: spec.title == nil ? 17 : 14, weight: .medium))
            config.title = spec.title
            config.imagePadding = 6
            if let title = spec.title {
                var text = AttributeContainer()
                text.font = UIFont.systemFont(ofSize: 15, weight: .semibold)
                config.attributedTitle = AttributedString(title, attributes: text)
            } else {
                config.attributedTitle = nil
            }
            view.button.configuration = config
            (view.glass ?? view.button).overrideUserInterfaceStyle = spec.dark ? .dark : .unspecified
            view.button.isEnabled = !spec.disabled
            view.button.accessibilityLabel = spec.badge.map { "\(spec.label), \($0) new" } ?? spec.label
            view.badge.text = spec.badge.map { " \($0) " }
            view.badge.isHidden = spec.badge == nil
            view.badge.sizeToFit()
            let badgeWidth = max(18, view.badge.bounds.width)
            // On iOS 26 the badge sits on this layer, above the glass (the glass clips to its shape).
            view.badge.frame = view.glass == nil
                ? CGRect(x: side - badgeWidth + 4, y: -4, width: badgeWidth, height: 18)
                : CGRect(x: rect.maxX - badgeWidth + 4, y: rect.minY - 4, width: badgeWidth, height: 18)
        }
    }

    private static func baseConfiguration() -> UIButton.Configuration {
        var config: UIButton.Configuration
        if #available(iOS 26.0, *) {
            // The glass is the button's own effect view; the button only draws the symbol.
            config = .plain()
        } else {
            config = .gray()
        }
        config.cornerStyle = .capsule
        config.baseForegroundColor = .label
        return config
    }

    private func make(_ id: String) -> (button: UIButton, badge: UILabel, glass: UIVisualEffectView?) {
        let button = UIButton(configuration: Self.baseConfiguration())
        button.addAction(UIAction { [weak self] _ in
            UISelectionFeedbackGenerator().selectionChanged()
            self?.onTap?(id)
        }, for: .touchUpInside)
        let badge = UILabel()
        badge.font = .systemFont(ofSize: 10, weight: .semibold)
        badge.textColor = .white
        badge.backgroundColor = .systemBlue
        badge.textAlignment = .center
        badge.layer.cornerRadius = 9
        badge.clipsToBounds = true
        badge.isHidden = true
        var glass: UIVisualEffectView?
        if #available(iOS 26.0, *), let container {
            let effect = UIGlassEffect()
            effect.isInteractive = true
            let piece = UIVisualEffectView(effect: effect)
            piece.clipsToBounds = true
            piece.layer.cornerCurve = .continuous
            piece.contentView.addSubview(button)
            container.contentView.addSubview(piece)
            addSubview(badge)
            glass = piece
        } else {
            button.addSubview(badge)
            button.clipsToBounds = false
            addSubview(button)
        }
        let view = (button: button, badge: badge, glass: glass)
        views[id] = view
        return view
    }
}

extension Notification.Name {
    /// LP-256: posted by MainViewController when the phone is shaken.
    static let lpShake = Notification.Name("one.lifeportal.shake")
}

