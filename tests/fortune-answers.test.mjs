import test from "node:test";
import assert from "node:assert/strict";
import { FORTUNE_ANSWERS, fortuneAnswerForTicket, pickFortuneAnswer } from "../js/features/fortuneAnswers.js";

test("rare fortune has exactly 0.5 percent of tickets; other answers are equally likely", () => {
  const counts = new Map();
  for (let ticket=0;ticket<1600;ticket++) {
    const answer=fortuneAnswerForTicket(ticket);
    counts.set(answer,(counts.get(answer)||0)+1);
  }
  assert.equal(counts.get("Увольняйся")/1600,.005);
  for (const answer of FORTUNE_ANSWERS) assert.equal(counts.get(answer),199);
  assert.equal(counts.size,9);
});

test("random selection rejects modulo bias and accepts rare and ordinary answers", () => {
  const values=[0xffffffff,0,8,207,1599];
  const random={ getRandomValues(buffer){buffer[0]=values.shift();return buffer;} };
  assert.equal(pickFortuneAnswer(random),"Увольняйся");
  assert.equal(pickFortuneAnswer(random),"Да");
  assert.equal(pickFortuneAnswer(random),"Нет");
  assert.equal(pickFortuneAnswer(random),"Спроси еще раз");
  for (const ticket of [-1,1600,.5,NaN]) assert.throws(()=>fortuneAnswerForTicket(ticket),RangeError);
});
