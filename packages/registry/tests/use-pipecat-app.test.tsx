import { PipecatClient, RTVIEvent } from "@pipecat-ai/client-js";
import { act, renderHook, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  usePipecatApp,
  type UsePipecatAppOptions,
} from "@/hooks/use-pipecat-app";
import { StubTransport } from "./helpers/stub-transport";

const transports = vi.hoisted(() => ({
  createTransport: vi.fn(),
  loadTransport: vi.fn(),
}));

vi.mock("@/lib/transports", () => ({
  createTransport: transports.createTransport,
  loadTransport: transports.loadTransport,
}));

// Network-touching client methods are spied so no test awaits a bot-ready
// signal that never comes. The client itself stays the real class over a
// real Transport subclass.
let connectSpy: ReturnType<typeof vi.spyOn>;
let startBotSpy: ReturnType<typeof vi.spyOn>;
let startBotAndConnectSpy: ReturnType<typeof vi.spyOn>;
let initDevicesSpy: ReturnType<typeof vi.spyOn>;
let disconnectSpy: ReturnType<typeof vi.spyOn>;

let lastTransport: StubTransport | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  lastTransport = null;
  transports.createTransport.mockImplementation(async () => {
    lastTransport = new StubTransport();
    return lastTransport;
  });
  connectSpy = vi
    .spyOn(PipecatClient.prototype, "connect")
    .mockResolvedValue(undefined as never);
  startBotSpy = vi
    .spyOn(PipecatClient.prototype, "startBot")
    .mockResolvedValue({} as never);
  startBotAndConnectSpy = vi
    .spyOn(PipecatClient.prototype, "startBotAndConnect")
    .mockResolvedValue(undefined as never);
  initDevicesSpy = vi
    .spyOn(PipecatClient.prototype, "initDevices")
    .mockResolvedValue(undefined);
  disconnectSpy = vi
    .spyOn(PipecatClient.prototype, "disconnect")
    .mockResolvedValue(undefined as never);
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function renderApp(initialProps: UsePipecatAppOptions = {}) {
  const utils = renderHook(
    (props: UsePipecatAppOptions) => usePipecatApp(props),
    {
      initialProps,
    },
  );
  await waitFor(() => expect(utils.result.current.client).not.toBeNull());
  return utils;
}

describe("usePipecatApp", () => {
  it("uses the app's explicit factory without loading unrelated packages", async () => {
    const factory = vi.fn(async () => new StubTransport());
    const options = { enableCamera: false };
    const { result } = await renderApp({
      transportFactory: factory,
      transportOptions: options,
    });
    expect(result.current.client).not.toBeNull();
    expect(factory).toHaveBeenCalledWith(options);
    expect(transports.createTransport).not.toHaveBeenCalled();
  });

  it("surfaces a rejected explicit factory", async () => {
    const { result } = renderHook(() =>
      usePipecatApp({
        transportFactory: async () => {
          throw new Error("factory failed");
        },
      }),
    );
    await waitFor(() => expect(result.current.error).toBe("factory failed"));
    expect(result.current.client).toBeNull();
  });

  it("surfaces initialization callback failures", async () => {
    const { result } = await renderApp({
      onClient: () => {
        throw new Error("listener setup failed");
      },
    });
    await waitFor(() =>
      expect(result.current.error).toBe("listener setup failed"),
    );
  });

  it("surfaces disconnect failures without rejecting to the UI", async () => {
    const { result } = await renderApp();
    disconnectSpy.mockRejectedValue(new Error("disconnect failed"));
    await act(async () => {
      await result.current.disconnect();
    });
    expect(result.current.error).toBe(
      "Failed to disconnect: disconnect failed",
    );
  });

  it("handles a rejected disconnect during unmount", async () => {
    const { unmount } = await renderApp();
    disconnectSpy.mockRejectedValue(new Error("cleanup failed"));
    unmount();
    await act(async () => {
      await Promise.resolve();
    });
    expect(disconnectSpy).toHaveBeenCalled();
  });

  it("catches device failures before the real SDK connect can leave them pending", async () => {
    connectSpy.mockRestore();
    initDevicesSpy.mockRejectedValueOnce(new Error("microphone access denied"));
    const { result } = await renderApp({
      connectParams: { webrtcRequestParams: { endpoint: "/offer" } },
    });
    await act(() => result.current.connect());
    expect(result.current.error).toBe(
      "Failed to start session: microphone access denied",
    );
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it("catches device failures before starting a bot", async () => {
    initDevicesSpy.mockRejectedValueOnce(new Error("microphone access denied"));
    const { result } = await renderApp({
      startBotParams: { endpoint: "/start" },
    });
    await act(() => result.current.connect());
    expect(result.current.error).toBe(
      "Failed to start session: microphone access denied",
    );
    expect(startBotSpy).not.toHaveBeenCalled();
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "cancels work after a late device permission grant (endpoint: %s)",
    async (endpoint) => {
      let finishInit!: () => void;
      initDevicesSpy.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            finishInit = resolve;
          }),
      );
      const { result, unmount } = await renderApp({
        connectParams: endpoint ? { endpoint: "/start" } : {},
      });
      let pending!: Promise<void>;
      await act(async () => {
        pending = result.current.connect();
      });
      unmount();
      await act(async () => {
        finishInit();
        await pending;
      });
      expect(startBotSpy).not.toHaveBeenCalled();
      expect(connectSpy).not.toHaveBeenCalled();
      expect(disconnectSpy).toHaveBeenCalledTimes(2);
    },
  );

  it("releases devices initialized after an unmount", async () => {
    let finishInit!: () => void;
    initDevicesSpy.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishInit = resolve;
        }),
    );
    const { unmount } = await renderApp({
      initDevicesOnMount: true,
      connectOnMount: true,
    });
    unmount();
    await act(async () => {
      finishInit();
    });
    expect(connectSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).toHaveBeenCalledTimes(2);
  });

  it("cancels automatic connection while device permission is pending", async () => {
    let finishInit!: () => void;
    initDevicesSpy.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finishInit = resolve;
        }),
    );
    const { result } = await renderApp({
      initDevicesOnMount: true,
      connectOnMount: true,
    });
    await act(async () => {
      await result.current.disconnect();
      finishInit();
    });
    expect(connectSpy).not.toHaveBeenCalled();
    expect(startBotSpy).not.toHaveBeenCalled();
    expect(disconnectSpy).toHaveBeenCalledTimes(2);
  });

  it("ignores repeated connect clicks while startBot is pending", async () => {
    let resolveStart!: (value: Record<string, unknown>) => void;
    startBotSpy.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    const { result } = await renderApp({
      startBotParams: { endpoint: "/start" },
    });
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.connect();
      await result.current.connect();
    });
    expect(startBotSpy).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveStart({});
      await pending;
    });
    expect(connectSpy).toHaveBeenCalledTimes(1);
  });

  it("does not connect a late startBot response after unmount", async () => {
    let resolveStart!: (value: Record<string, unknown>) => void;
    startBotSpy.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    const { result, unmount } = await renderApp({
      startBotParams: { endpoint: "/start" },
    });
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.connect();
    });
    unmount();
    await act(async () => {
      resolveStart({});
      await pending;
    });
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it("does not connect a late endpoint response after disconnect", async () => {
    let resolveStart!: (value: Record<string, unknown>) => void;
    startBotSpy.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    const { result } = await renderApp({
      connectParams: { endpoint: "/start" },
    });
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.connect();
    });
    await act(async () => {
      await result.current.disconnect();
      resolveStart({});
      await pending;
    });
    expect(connectSpy).not.toHaveBeenCalled();
  });

  it("builds a client for the default transport", async () => {
    const onClient = vi.fn();
    const { result } = await renderApp({ onClient });
    expect(transports.createTransport).toHaveBeenCalledWith(
      "smallwebrtc",
      undefined,
    );
    expect(onClient).toHaveBeenCalledTimes(1);
    expect(onClient).toHaveBeenCalledWith(result.current.client);
    expect(result.current.error).toBeNull();
  });

  it("leaves exactly one live client under StrictMode", async () => {
    const onClient = vi.fn();
    const { result, unmount } = renderHook(() => usePipecatApp({ onClient }), {
      wrapper: StrictMode,
    });
    await waitFor(() => expect(result.current.client).not.toBeNull());
    // The aborted first effect run bails before construction, so only one
    // client is ever created and nothing needed disconnecting.
    expect(onClient).toHaveBeenCalledTimes(1);
    unmount();
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
  });

  it("surfaces transport load failures instead of spinning forever", async () => {
    transports.createTransport.mockRejectedValueOnce(
      new Error(
        'Failed to load transport "daily". Make sure the package is installed: npm install @pipecat-ai/daily-transport.',
      ),
    );
    const { result } = renderHook(() =>
      usePipecatApp({ transportType: "daily" }),
    );
    await waitFor(() =>
      expect(result.current.error).toContain(
        "npm install @pipecat-ai/daily-transport",
      ),
    );
    expect(result.current.client).toBeNull();
  });

  it("starts a bot then connects for endpoint-shaped connectParams", async () => {
    const connectParams = { endpoint: "/api/start" };
    const { result } = await renderApp({ connectParams });
    await act(() => result.current.connect());
    expect(startBotSpy).toHaveBeenCalledWith(connectParams);
    expect(connectSpy).toHaveBeenCalledWith({});
    expect(startBotAndConnectSpy).not.toHaveBeenCalled();
  });

  it("connects directly with plain connectParams", async () => {
    const connectParams = { webrtcUrl: "http://localhost:7860/api/offer" };
    const { result } = await renderApp({ connectParams });
    await act(() => result.current.connect());
    expect(connectSpy).toHaveBeenCalledWith(connectParams);
    expect(startBotAndConnectSpy).not.toHaveBeenCalled();
  });

  it("runs the startBot flow with transformer and smallwebrtc iceConfig", async () => {
    const iceServers = [{ urls: "stun:stun.example.com" }];
    startBotSpy.mockResolvedValue({ iceConfig: { iceServers } } as never);
    const transformer = vi.fn((response: unknown) => ({
      transformed: true,
      response,
    }));
    const { result } = await renderApp({
      startBotParams: { endpoint: "/api/bot" },
      startBotResponseTransformer:
        transformer as UsePipecatAppOptions["startBotResponseTransformer"],
    });
    await act(() => result.current.connect());
    expect(startBotSpy).toHaveBeenCalledWith({
      requestData: {},
      endpoint: "/api/bot",
    });
    expect(
      (lastTransport as unknown as { iceServers?: unknown })?.iceServers,
    ).toEqual(iceServers);
    expect(transformer).toHaveBeenCalledTimes(1);
    expect(connectSpy).toHaveBeenCalledWith(
      expect.objectContaining({ transformed: true }),
    );
    expect(result.current.rawStartBotResponse).toEqual({
      iceConfig: { iceServers },
    });
    expect(result.current.transformedStartBotResponse).toEqual(
      expect.objectContaining({ transformed: true }),
    );
  });

  it("surfaces the real connect error message and clears it", async () => {
    connectSpy.mockRejectedValueOnce(new Error("bot exploded") as never);
    const { result } = await renderApp({});
    await act(() => result.current.connect());
    expect(result.current.error).toBe("Failed to start session: bot exploded");
    act(() => result.current.clearError());
    expect(result.current.error).toBeNull();
  });

  it("ignores connect() while in a non-connectable state", async () => {
    const { result } = await renderApp({});
    lastTransport!.state = "connecting";
    await act(() => result.current.connect());
    expect(connectSpy).not.toHaveBeenCalled();
    expect(startBotAndConnectSpy).not.toHaveBeenCalled();
  });

  it("sequences initDevicesOnMount before connectOnMount", async () => {
    const order: string[] = [];
    initDevicesSpy.mockImplementation(async () => {
      order.push("initDevices");
    });
    connectSpy.mockImplementation((async () => {
      order.push("connect");
    }) as never);
    await renderApp({ initDevicesOnMount: true, connectOnMount: true });
    // The SDK makes the second initDevices() a no-op.
    await waitFor(() =>
      expect(order).toEqual(["initDevices", "initDevices", "connect"]),
    );
  });

  it("initializes devices before every connect so a reconnect turns them back on", async () => {
    const order: string[] = [];
    initDevicesSpy.mockImplementation(async () => {
      order.push("initDevices");
    });
    connectSpy.mockImplementation((async () => {
      order.push("connect");
    }) as never);
    const { result } = await renderApp();
    await act(() => result.current.connect());
    await act(() => result.current.disconnect());
    await act(() => result.current.connect());
    expect(order).toEqual(["initDevices", "connect", "initDevices", "connect"]);
  });

  it("re-initializes devices after a disconnect when initDevicesOnMount is set", async () => {
    const { result } = await renderApp({ initDevicesOnMount: true });
    await waitFor(() => expect(initDevicesSpy).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.client!.emit(RTVIEvent.Disconnected);
    });
    expect(initDevicesSpy).toHaveBeenCalledTimes(2);
  });

  it("leaves devices alone after a disconnect without initDevicesOnMount", async () => {
    const { result } = await renderApp();
    act(() => {
      result.current.client!.emit(RTVIEvent.Disconnected);
    });
    expect(initDevicesSpy).not.toHaveBeenCalled();
  });

  it("does not re-initialize devices for an unmounted client", async () => {
    const { result, unmount } = await renderApp({ initDevicesOnMount: true });
    await waitFor(() => expect(initDevicesSpy).toHaveBeenCalledTimes(1));
    const client = result.current.client!;
    unmount();
    client.emit(RTVIEvent.Disconnected);
    expect(initDevicesSpy).toHaveBeenCalledTimes(1);
  });

  it("releases devices re-initialized after an unmount", async () => {
    const { result, unmount } = await renderApp({ initDevicesOnMount: true });
    await waitFor(() => expect(initDevicesSpy).toHaveBeenCalledTimes(1));
    let finishInit!: () => void;
    initDevicesSpy.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishInit = resolve;
        }),
    );
    act(() => {
      result.current.client!.emit(RTVIEvent.Disconnected);
    });
    expect(initDevicesSpy).toHaveBeenCalledTimes(2);
    unmount();
    const disconnectsAtUnmount = disconnectSpy.mock.calls.length;
    await act(async () => {
      finishInit();
    });
    expect(disconnectSpy).toHaveBeenCalledTimes(disconnectsAtUnmount + 1);
  });

  it("surfaces a re-init failure without replacing an earlier error", async () => {
    const { result } = await renderApp({ initDevicesOnMount: true });
    await waitFor(() => expect(initDevicesSpy).toHaveBeenCalledTimes(1));
    initDevicesSpy.mockRejectedValueOnce(new Error("microphone access denied"));
    await act(async () => {
      result.current.client!.emit(RTVIEvent.Disconnected);
    });
    expect(result.current.error).toBe("microphone access denied");

    initDevicesSpy.mockRejectedValueOnce(new Error("camera access denied"));
    await act(async () => {
      result.current.client!.emit(RTVIEvent.Disconnected);
    });
    expect(result.current.error).toBe("microphone access denied");
  });

  it("rebuilds only when transportType changes", async () => {
    const onClient = vi.fn();
    const { result, rerender } = await renderApp({ onClient });
    const firstClient = result.current.client;

    rerender({ onClient, connectParams: { endpoint: "/changed" } });
    await waitFor(() => expect(result.current.client).toBe(firstClient));
    expect(onClient).toHaveBeenCalledTimes(1);
    expect(disconnectSpy).not.toHaveBeenCalled();

    rerender({ onClient, transportType: "websocket" });
    await waitFor(() => expect(onClient).toHaveBeenCalledTimes(2));
    expect(disconnectSpy).toHaveBeenCalledTimes(1);
    expect(transports.createTransport).toHaveBeenLastCalledWith(
      "websocket",
      undefined,
    );
  });
});
