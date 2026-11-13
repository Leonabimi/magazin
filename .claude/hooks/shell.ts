// Shared by the Bash hooks: splits a command into a pipeline of words, refusing any shell syntax
// beyond plain words, quotes and `|`, so a hook can check every command that will run.

const PLAIN = /[\w./:=@,%+*-]/;

/** The command as pipeline segments of words, or undefined when it uses any other shell syntax. */
export const pipeline = (command: string): string[][] | undefined => {
  const segments: string[][] = [[]];
  let word = "";
  let started = false;
  let quote = "";
  const endWord = () => {
    if (started) segments[segments.length - 1].push(word);
    word = "";
    started = false;
  };
  for (const char of command.trim()) {
    if (quote) {
      if (char === quote) quote = "";
      else if (char === "\n" || (quote === '"' && /[$`\\!]/.test(char))) return undefined;
      else word += char;
    } else if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (char === " ") {
      endWord();
    } else if (char === "|") {
      endWord();
      segments.push([]);
    } else if (PLAIN.test(char) || (started && /[~^]/.test(char))) {
      // `~` expands only at the start of a word, so HEAD~1 and HEAD^ stay plain.
      word += char;
      started = true;
    } else {
      return undefined;
    }
  }
  if (quote) return undefined;
  endWord();
  return segments.every((segment) => segment.length > 0) ? segments : undefined;
};
