declare namespace chrome {
  namespace tabs {
    interface Tab {
      id?: number;
      windowId?: number;
      url?: string;
      title?: string;
    }
    function query(queryInfo: { active?: boolean; currentWindow?: boolean }): Promise<Tab[]>;
    function create(createProperties: { url: string }): Promise<Tab>;
    function sendMessage(tabId: number, message: unknown): Promise<unknown>;
    const onUpdated: {
      addListener(
        callback: (tabId: number, changeInfo: { status?: string; url?: string }, tab: Tab) => void,
      ): void;
      removeListener(
        callback: (tabId: number, changeInfo: { status?: string; url?: string }, tab: Tab) => void,
      ): void;
    };
  }

  namespace storage {
    interface StorageArea {
      get(keys: string | string[]): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    }
    const local: StorageArea;
    const session: StorageArea;
  }

  namespace sidePanel {
    function open(options: { windowId?: number; tabId?: number }): Promise<void>;
    function setPanelBehavior(behavior: { openPanelOnActionClick?: boolean }): Promise<void>;
  }

  namespace contextMenus {
    interface OnClickData {
      menuItemId: string | number;
      srcUrl?: string;
      selectionText?: string;
    }
    function removeAll(callback?: () => void): void;
    function create(createProperties: {
      id: string;
      title: string;
      contexts: string[];
    }): void;
    const onClicked: {
      addListener(callback: (info: OnClickData, tab?: tabs.Tab) => void): void;
    };
  }

  namespace cookies {
    interface CookieChangeInfo {
      removed: boolean;
      cookie: {
        domain: string;
        name: string;
      };
    }
    const onChanged: {
      addListener(callback: (changeInfo: CookieChangeInfo) => void): void;
      removeListener(callback: (changeInfo: CookieChangeInfo) => void): void;
    };
  }

  namespace runtime {
    interface MessageSender {
      tab?: tabs.Tab;
    }
    function sendMessage(message: unknown): Promise<unknown>;
    const onInstalled: {
      addListener(callback: () => void): void;
    };
    const onMessage: {
      addListener<T = unknown>(
        callback: (
          message: T,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | undefined,
      ): void;
      removeListener<T = unknown>(
        callback: (
          message: T,
          sender: MessageSender,
          sendResponse: (response?: unknown) => void,
        ) => boolean | undefined,
      ): void;
    };
  }
}
