/* Star Catcher - your own Game Boy Advance game. Change anything and the ROM rebuilds.
   D-pad: move.  A: go faster.  START: pause or play again.
   pocket.h is the little game library built into PocketStudio (the README lists it). */
#include <pocket.h>

#define ITEMS 6

static const char *const ship[] = {
  "....77....",
  "...7CC7...",
  "..7CCCC7..",
  ".77CCCC77.",
  "7777777777",
  "77.9..9.77",
};
static const char *const star[] = {
  "...A...",
  "..AAA..",
  "AAAAAAA",
  ".AAAAA.",
  ".AA.AA.",
};
static const char *const rock[] = {
  "..555..",
  ".56655.",
  "5555655",
  "5655555",
  ".55555.",
};

typedef struct { int x, y, speed; bool bad; } Item;
static Item items[ITEMS];
static int px, py, score, lives, best;

static void drop(Item *it, int height) {
  it->x = pk_range(2, SCREEN_W - 10);
  it->y = -pk_range(8, height);
  it->speed = pk_range(1, 2 + score / 15);
  it->bad = pk_range(0, 3) == 0;
}

static void reset(void) {
  int i;
  px = SCREEN_W / 2 - 5; py = SCREEN_H - 14; score = 0; lives = 3;
  for (i = 0; i < ITEMS; i++) drop(&items[i], SCREEN_H);
}

static void sky(void) {
  int i;
  pk_clear(NAVY);
  for (i = 0; i < 40; i++)
    pk_pixel((i * 73) % SCREEN_W, (i * 41 + (int)pk_frames() / (1 + i % 3)) % SCREEN_H, i % 4 ? SLATE : SILVER);
  pk_rect(0, SCREEN_H - 6, SCREEN_W, 6, FOREST);
}

int main(void) {
  int i, playing = 0, paused = 0;
  pk_init();
  reset();
  for (;;) {
    u32 keys = pk_keys(), hit = pk_pressed();
    if (!playing) {
      if (hit & (KEY_START | KEY_A)) { pk_seed(pk_frames() * 2654435761u); reset(); playing = 1; }
    } else if (hit & KEY_START) {
      paused = !paused;
    } else if (!paused) {
      int speed = (keys & KEY_A) ? 4 : 2;
      if (keys & KEY_LEFT) px -= speed;
      if (keys & KEY_RIGHT) px += speed;
      if (keys & KEY_UP) py -= speed;
      if (keys & KEY_DOWN) py += speed;
      if (px < 0) px = 0;
      if (px > SCREEN_W - 10) px = SCREEN_W - 10;
      if (py < 12) py = 12;
      if (py > SCREEN_H - 12) py = SCREEN_H - 12;
      for (i = 0; i < ITEMS; i++) {
        Item *it = &items[i];
        it->y += it->speed;
        if (it->y > SCREEN_H) drop(it, 40);
        else if (pk_overlap(px, py, 10, 6, it->x, it->y, 7, 5)) {
          if (it->bad) { lives--; pk_beep(110, 16); }
          else { score++; pk_beep(880, 6); }
          drop(it, 40);
          if (lives == 0) { playing = 0; if (score > best) best = score; }
        }
      }
    }
    sky();
    if (playing) {
      for (i = 0; i < ITEMS; i++) pk_sprite(items[i].x, items[i].y, items[i].bad ? rock : star, 5);
      pk_sprite(px, py, ship, 6);
      pk_text(4, 2, "SCORE", WHITE); pk_number(40, 2, score, YELLOW);
      for (i = 0; i < lives; i++) pk_rect(SCREEN_W - 10 - i * 9, 2, 7, 7, RED);
      if (paused) pk_text(SCREEN_W / 2 - 18, SCREEN_H / 2, "PAUSED", WHITE);
    } else {
      pk_text(SCREEN_W / 2 - 36, 40, "STAR CATCHER", YELLOW);
      pk_sprite_scaled(SCREEN_W / 2 - 20, 60, ship, 6, 4);
      pk_text(SCREEN_W / 2 - 63, 100, "CATCH STARS, DODGE ROCKS", SILVER);
      pk_text(SCREEN_W / 2 - 33, 116, "PRESS START", (pk_frames() & 32) ? WHITE : SILVER);
      if (best) { pk_text(SCREEN_W / 2 - 30, 130, "BEST", GREEN); pk_number(SCREEN_W / 2, 130, best, GREEN); }
    }
    pk_flip();
  }
}
