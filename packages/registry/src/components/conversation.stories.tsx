import type { ConversationMessage } from "@pipecat-ai/client-react";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { ConversationView } from "@/components/pipecat/conversation";

const now = Date.now();

function msg(partial: Record<string, unknown>): ConversationMessage {
  return partial as unknown as ConversationMessage;
}

const MESSAGES: ConversationMessage[] = [
  msg({
    role: "user",
    createdAt: new Date(now - 60_000).toISOString(),
    parts: [{ text: "Hey! What's the weather like in Amsterdam?" }],
  }),
  msg({
    role: "function_call",
    createdAt: new Date(now - 55_000).toISOString(),
    functionCall: {
      function_name: "get_weather",
      status: "completed",
      args: { location: "Amsterdam" },
      result: { temperature: 19, conditions: "partly cloudy" },
    },
  }),
  msg({
    role: "assistant",
    createdAt: new Date(now - 50_000).toISOString(),
    parts: [
      {
        text: {
          spoken: "It's about 19 degrees and partly cloudy. ",
          unspoken: "Perfect weather for a canal walk.",
        },
      },
    ],
  }),
  msg({
    role: "assistant",
    createdAt: new Date(now - 5_000).toISOString(),
    parts: [],
  }),
];

const NOLAN = { label: "Nolan", number: 1 };
const ADA = { label: "Ada", number: 2 };
const SAM = { label: "Sam", number: 3 };

const VOICES: ConversationMessage[] = [
  msg({
    role: "user",
    createdAt: new Date(now - 60_000).toISOString(),
    parts: [{ text: "Tell me about the worst trip you two ever took." }],
  }),
  msg({
    role: "assistant",
    speaker: NOLAN,
    createdAt: new Date(now - 55_000).toISOString(),
    parts: [
      {
        text: {
          spoken: "We missed the last ferry off the island.",
          unspoken: "",
        },
        speaker: NOLAN,
      },
    ],
  }),
  msg({
    role: "assistant",
    backchannel: true,
    speaker: ADA,
    createdAt: new Date(now - 54_000).toISOString(),
    parts: [{ text: "Oh no.", speaker: ADA }],
  }),
  msg({
    role: "assistant",
    speaker: ADA,
    createdAt: new Date(now - 50_000).toISOString(),
    parts: [
      {
        text: {
          spoken: "And it was my fault. ",
          unspoken: "I read the timetable upside down.",
        },
        speaker: ADA,
      },
    ],
  }),
  msg({
    role: "assistant",
    speaker: SAM,
    createdAt: new Date(now - 45_000).toISOString(),
    parts: [
      {
        text: { spoken: "I was the one who had to swim.", unspoken: "" },
        speaker: SAM,
      },
    ],
  }),
];

const meta = {
  title: "Components/Conversation",
  component: ConversationView,
} satisfies Meta<typeof ConversationView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <div className="h-96 w-120 rounded-xl border">
      <ConversationView messages={MESSAGES} />
    </div>
  ),
};

export const CustomLabels: Story = {
  render: () => (
    <div className="h-96 w-120 rounded-xl border">
      <ConversationView
        messages={MESSAGES}
        assistantLabel="Agent"
        clientLabel="You"
      />
    </div>
  ),
};

export const Empty: Story = {
  render: () => (
    <div className="h-64 w-120 rounded-xl border">
      <ConversationView messages={[]} />
    </div>
  ),
};

/**
 * A bot that speaks with several voices, each run labelled with its name and
 * colored by voice after the first.
 */
export const SeveralVoices: Story = {
  render: () => (
    <div className="h-96 w-120 rounded-xl border">
      <ConversationView messages={VOICES} clientLabel="You" />
    </div>
  ),
};
