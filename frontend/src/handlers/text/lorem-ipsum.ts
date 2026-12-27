import { whole } from "../numbers";
import { below, pick } from "../random";
import { plural, type Handler } from "../types";
const opening = "lorem ipsum dolor sit amet consectetur adipiscing elit".split(
  " ",
);
const words =
  "a ac accumsan ad aenean aliquam aliquet ante aptent arcu at auctor augue bibendum blandit commodo condimentum congue consequat conubia convallis cras cubilia curabitur cursus dapibus diam dictum dictumst dignissim dui duis efficitur egestas eget eleifend elementum enim erat eros est et etiam eu euismod ex facilisis fames faucibus felis fermentum feugiat finibus fringilla fusce gravida habitant hendrerit himenaeos iaculis id imperdiet in integer interdum justo lacinia lacus laoreet lectus leo libero ligula litora lobortis luctus maecenas magna malesuada massa mattis mauris maximus metus mi molestie mollis morbi nam nec neque netus nibh nisi nisl non nostra nulla nullam nunc odio orci ornare pellentesque per pharetra phasellus placerat porta porttitor posuere potenti praesent pretium primis proin pulvinar purus quam quis quisque rhoncus risus rutrum sagittis sapien scelerisque sed sem semper senectus sociosqu sodales sollicitudin suscipit suspendisse taciti tellus tempor tempus tincidunt tortor torquent tristique turpis ullamcorper ultrices ultricies urna ut varius vehicula vel velit venenatis vestibulum vitae vivamus viverra volutpat vulputate".split(
    " ",
  );
const handler: Handler = (_, options) => {
  const count = whole(options.count, "amount", 1, 500);
  let classic: string[] = options.classic ? [...opening] : [];
  let last = "";
  const word = () => {
    if (classic.length) return classic.shift()!;
    let next;
    do next = pick(words);
    while (next === last);
    return (last = next);
  };
  const sentence = () => {
    const n = classic.length || 6 + below(9);
    const list = Array.from({ length: n }, word);
    const comma = n > 8 ? 3 + below(n - 6) : 0;
    const text = list.map((w, i) => (i + 1 === comma ? w + "," : w)).join(" ");
    return text[0].toUpperCase() + text.slice(1) + ".";
  };
  const paragraph = () =>
    Array.from({ length: 4 + below(4) }, sentence).join(" ");
  const text =
    options.unit === "words"
      ? Array.from({ length: count }, word).join(" ")
      : options.unit === "sentences"
        ? Array.from({ length: count }, sentence).join(" ")
        : Array.from({ length: count }, paragraph).join("\n\n");
  return { text, message: plural(text.split(/\s+/).length, "word") };
};
export default handler;
