import ExpoModulesCore
import Foundation

// iCloud key-value storage (NSUbiquitousKeyValueStore) for Sharp Years progress.
// Apple keeps a copy on the device and syncs it to every device signed in to the same Apple ID.
// When iCloud is off or signed out, reads and writes still work on the device and simply don't sync.
public class ICloudKvModule: Module {
  private var observer: NSObjectProtocol?
  private var store: NSUbiquitousKeyValueStore { NSUbiquitousKeyValueStore.default }

  public func definition() -> ModuleDefinition {
    Name("ICloudKv")

    // reason: "server" (another device changed it), "initial" (first download on this device),
    // "quota" (too much data) or "account" (a different Apple ID signed in). keys: the keys that changed.
    Events("onChange")

    OnCreate {
      self.observer = NotificationCenter.default.addObserver(
        forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification,
        object: self.store,
        queue: .main
      ) { [weak self] note in
        let info = note.userInfo ?? [:]
        let code = info[NSUbiquitousKeyValueStoreChangeReasonKey] as? Int ?? -1
        let keys = info[NSUbiquitousKeyValueStoreChangedKeysKey] as? [String] ?? []
        let reason: String
        switch code {
        case NSUbiquitousKeyValueStoreServerChange: reason = "server"
        case NSUbiquitousKeyValueStoreInitialSyncChange: reason = "initial"
        case NSUbiquitousKeyValueStoreQuotaViolationChange: reason = "quota"
        case NSUbiquitousKeyValueStoreAccountChange: reason = "account"
        default: reason = "unknown"
        }
        self?.sendEvent("onChange", ["reason": reason, "keys": keys])
      }
      // Ask iCloud for anything newer as soon as the app starts.
      self.store.synchronize()
    }

    OnDestroy {
      if let observer = self.observer {
        NotificationCenter.default.removeObserver(observer)
      }
    }

    // True when the device is signed in to iCloud. Informational only: the store works either way.
    Function("isSignedIn") { () -> Bool in
      FileManager.default.ubiquityIdentityToken != nil
    }

    Function("getString") { (key: String) -> String? in
      self.store.string(forKey: key)
    }

    Function("setString") { (key: String, value: String) -> Void in
      self.store.set(value, forKey: key)
      self.store.synchronize()
    }

    // Asks iCloud to send and fetch changes soon. Returns false only if the app lacks the iCloud entitlement.
    Function("synchronize") { () -> Bool in
      self.store.synchronize()
    }
  }
}
