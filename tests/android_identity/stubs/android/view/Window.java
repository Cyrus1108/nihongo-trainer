package android.view;

public class Window {
    private final View decor = new View();
    private final WindowInsetsController insetsController = new WindowInsetsController();
    public View getDecorView() { return decor; }
    public WindowInsetsController getInsetsController() { return insetsController; }
}
