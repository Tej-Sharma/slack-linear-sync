import { useRef, useState } from "react";

import { Input } from "../ui/input";

/** One line of text. Enter or leaving it saves, Escape does not. */
export function LineInput(props: {
  readonly text: string;
  readonly label: string;
  readonly placeholder?: string;
  readonly staysOpen?: boolean;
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
  return (
    <Input
      size="sm"
      autoFocus
      value={text}
      aria-label={props.label}
      placeholder={props.placeholder}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => {
        if (isLeft.current) return;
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
}
