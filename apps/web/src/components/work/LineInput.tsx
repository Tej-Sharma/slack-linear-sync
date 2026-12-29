import { useRef, useState, type ReactNode } from "react";

import { Button } from "../ui/button";
import { Input } from "../ui/input";

/** One line of text. Enter or leaving it saves, Escape does not. */
export function LineInput(props: {
  readonly text: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly staysOpen?: boolean;
  /** A button at the end that takes the text, also an empty one, instead of saving it. */
  readonly action?: { readonly label: ReactNode; readonly onPick: (text: string) => void };
  readonly onSave: (text: string) => void;
  readonly onCancel: () => void;
}) {
  const [text, setText] = useState(props.text);
  // The field also loses the focus when Enter or Escape takes it away.
  const isLeft = useRef(false);
  const save = () => {
    isLeft.current = props.staysOpen !== true;
    props.onSave(text.trim());
    if (props.staysOpen) setText("");
  };
  const { action } = props;
  const input = (
    <Input
      size="sm"
      autoFocus
      value={text}
      aria-label={props.label}
      placeholder={props.placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={(event) => {
        if (isLeft.current || event.relatedTarget?.closest("[data-line-action]")) return;
        save();
        props.onCancel();
      }}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter") {
          event.preventDefault();
          save();
        } else if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          isLeft.current = true;
          props.onCancel();
        }
      }}
    />
  );
  if (action === undefined) return input;
  return (
    <>
      {input}
      <Button
        size="xs"
        variant="outline"
        data-line-action
        onClick={() => {
          isLeft.current = true;
          props.onCancel();
          action.onPick(text.trim());
        }}
      >
        {action.label}
      </Button>
    </>
  );
}
