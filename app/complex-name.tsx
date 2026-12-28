import { Fragment } from "react";

/** '현대1차(12,13,21동)'처럼 띄어쓰기 없는 긴 이름을 괄호 앞과 쉼표 뒤에서만 줄바꿈한다. */
export function ComplexName({ name }: { name: string }) {
  return name.split(/(?=\()|(?<=,)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>);
}
