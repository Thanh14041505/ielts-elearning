# PRODUCT REQUIREMENTS DOCUMENT (PRD)

## Hệ thống E-learning hỗ trợ học và thi thử IELTS

| Thuộc tính | Nội dung |
|---|---|
| Tên đề tài | Xây dựng hệ thống E-learning hỗ trợ học và thi thử IELTS |
| Tên tiếng Anh | Building an E-learning System for IELTS Learning and Mock Test Practice |
| Phiên bản | 1.0 - Draft baseline cho triển khai |
| Nền tảng | Web application |
| Frontend | React + JavaScript |
| Backend | Node.js + Express + JavaScript |
| Database | MySQL |
| Nhóm thực hiện | 2 sinh viên; phân chia chính theo FE và BE/Database |
| Nguồn yêu cầu | “Đề cương chi tiết” và “Hướng dẫn chi tiết” do nhóm cung cấp |

> **Nguyên tắc đọc tài liệu:** Phần phạm vi/chức năng phản ánh yêu cầu có trong tài liệu đồ án. Những chi tiết kiến trúc, API, bảo mật, mô hình dữ liệu và cách chia giai đoạn là đề xuất kỹ thuật nhằm giúp triển khai nhất quán; chúng không được xem là yêu cầu nguyên văn từ đề cương.

---

## 1. Tổng quan và vấn đề cần giải quyết

Xây dựng một ứng dụng web hỗ trợ học tập, ôn luyện và thi thử IELTS. Hệ thống cần phục vụ bốn nhóm người dùng: **Admin**, **Cán bộ quản lý**, **Giáo viên** và **Học viên**. Bên cạnh trải nghiệm học và làm bài của học viên, nền tảng cung cấp công cụ quản lý đào tạo, lớp học, bài học, tài liệu, ngân hàng câu hỏi, điểm số và tiến độ.

Hệ thống hỗ trợ cả bốn kỹ năng IELTS: Listening, Reading, Writing và Speaking. Listening/Reading được chấm tự động ở mức câu hỏi có đáp án xác định; Writing được giáo viên chấm và nhận xét; Speaking cho phép nộp video/tài liệu để giáo viên đánh giá. Hệ thống lưu lại lịch sử luyện tập/thi thử và cung cấp thống kê phục vụ giáo viên, cán bộ quản lý.

## 2. Mục tiêu sản phẩm

1. Xây dựng ứng dụng E-learning chạy trên trình duyệt, dùng React ở frontend, Node.js ở backend và MySQL để lưu trữ dữ liệu.
2. Phân quyền phù hợp cho Admin, Cán bộ quản lý, Giáo viên và Học viên.
3. Quản lý khóa học, lớp học, bài học, tài liệu, bài tập và ngân hàng câu hỏi IELTS.
4. Hỗ trợ luyện tập và thi thử với giới hạn thời gian, đồng hồ đếm ngược và lưu bài làm.
5. Tự động chấm Listening/Reading; hỗ trợ quy trình giáo viên chấm Writing và đánh giá bài nộp Speaking.
6. Theo dõi lịch sử làm bài, điểm số, thời gian làm bài, tiến độ và tỷ lệ hoàn thành khóa học.
7. Có nền tảng dữ liệu/kiến trúc đủ rõ để có thể nghiên cứu mở rộng AI phân tích kết quả, cá nhân hóa học tập trong tương lai.

### 2.1 Chỉ số hoàn thành đề xuất

- Bốn vai trò có thể đăng nhập và chỉ sử dụng được các chức năng đúng quyền.
- Tạo được khóa học, lớp học, bài học, tài liệu và phân công giáo viên/học viên.
- Tạo đề luyện tập/thi thử từ ngân hàng câu hỏi và hỗ trợ đủ bốn kỹ năng.
- Bài làm Listening/Reading có thể chấm tự động; bài Writing/Speaking có thể chuyển vào hàng đợi chấm thủ công.
- Học viên xem được kết quả đã được phép công bố và lịch sử bài làm của chính mình.
- Giáo viên chỉ truy cập được lớp được phân công; cán bộ quản lý có thể xem thống kê toàn bộ lớp.
- Các bước cài đặt, chạy dự án và tạo database có hướng dẫn tái hiện được từ README.

## 3. Phạm vi

### 3.1 Trong phạm vi

- Tài khoản, đăng nhập/đăng xuất và phân quyền 4 nhóm người dùng.
- Quản lý khóa học, lớp học, giáo viên được phân công, học viên thuộc lớp và lịch học/thông tin lớp.
- Quản lý bài học, video bài giảng, tài liệu, file nghe Listening, bài tập và tài nguyên học tập.
- Ngân hàng câu hỏi theo kỹ năng, chủ đề, độ khó và dạng câu hỏi.
- Tạo đề thủ công và hỗ trợ tạo đề theo tiêu chí từ ngân hàng câu hỏi.
- Luyện tập/thi thử có đồng hồ đếm ngược, thời hạn, lưu câu trả lời và tự nộp khi hết giờ.
- Tự chấm Listening/Reading; chấm và nhận xét Writing; nhận file/video phục vụ Speaking/Writing.
- Lịch sử kết quả, theo dõi tiến độ học tập và thống kê quản lý.
- Q&A/hỏi đáp cơ bản giữa học viên và giảng viên trong lớp.
- Import/Export Excel (.xlsx) cho dữ liệu phù hợp như ngân hàng câu hỏi; cho phép nộp Word/PowerPoint/PDF và loại file đa phương tiện được cấu hình.
- Chuẩn bị điểm mở rộng cho AI, không bắt buộc có tích hợp AI thực tế ở phiên bản đầu.

### 3.2 Ngoài phạm vi MVP / có thể mở rộng sau

- Tự động chấm Speaking/Writing bằng AI như một kết quả chính thức.
- Tích hợp thanh toán, thương mại điện tử, lớp học video trực tiếp hoặc ứng dụng mobile native.
- Cam kết điểm band chính xác tương đương kết quả thi IELTS chính thức. Nếu hiển thị band ước tính, cần bảng quy đổi đã được xác minh, có phiên bản và ghi rõ chỉ mang tính tham khảo.
- Tích hợp production với dịch vụ AI bên thứ ba trước khi nhóm xác định nhà cung cấp, chi phí, chính sách dữ liệu và tiêu chí đánh giá.

## 4. Người dùng và quyền hạn

### 4.1 Vai trò

**Admin**: quản lý toàn hệ thống, người dùng, phân quyền, khóa/lớp học, ngân hàng câu hỏi và cấu hình.

**Cán bộ quản lý (Manager/Staff)**: xem tất cả lớp học để giám sát hoạt động giảng dạy, điểm số, mức độ hoàn thành bài tập, tiến độ và thống kê. Không mặc định có quyền sửa đáp án hoặc chấm bài thay giáo viên.

**Giáo viên (Teacher)**: quản lý các lớp được phân công; tạo/quản lý bài học, tài liệu và bài tập trong phạm vi đó; thiết lập thời gian làm bài/hạn nộp; chấm điểm/nhận xét Writing và đánh giá bài nộp Speaking. Giáo viên chỉ được truy cập dữ liệu học viên trong các lớp mình phụ trách, trừ quyền ngân hàng câu hỏi chung nếu Admin cấp.

**Học viên (Student)**: đăng ký/đăng nhập, tham gia lớp/khóa học, truy cập nội dung, luyện tập/thi thử, nộp tệp, xem điểm/nhận xét và lịch sử của bản thân.

### 4.2 Ma trận quyền mức cao

- **Người dùng và vai trò:** Admin quản lý tài khoản và phân quyền; Cán bộ quản lý chủ yếu xem dữ liệu phục vụ giám sát; Giáo viên xem học viên trong lớp phụ trách; Học viên chỉ chỉnh sửa thông tin hồ sơ được phép của bản thân.
- **Khóa học/lớp học:** Admin quản lý toàn hệ thống; Cán bộ quản lý xem tất cả lớp; Giáo viên quản lý lớp được phân công; Học viên xem các lớp đã tham gia.
- **Bài học/tài liệu/bài tập:** Admin có toàn quyền; Cán bộ quản lý xem; Giáo viên tạo/sửa trong phạm vi được giao; Học viên xem nội dung đã công bố và nộp bài.
- **Ngân hàng câu hỏi/đề thi:** Admin quản lý cấu hình và toàn bộ dữ liệu; Cán bộ quản lý xem/thống kê; Giáo viên tạo/sửa theo quyền được cấp; Học viên không truy cập đáp án nội bộ.
- **Bài làm và lịch sử:** Admin có quyền quản trị; Cán bộ quản lý xem toàn hệ thống; Giáo viên xem lớp phụ trách; Học viên chỉ xem lịch sử của bản thân.
- **Chấm Writing/Speaking:** Giáo viên chấm bài thuộc lớp được phân công; Cán bộ quản lý theo dõi; Admin có thể điều phối theo quy trình quản trị; Học viên xem feedback đã công bố.
- **Thống kê và cấu hình:** Admin/Cán bộ quản lý xem thống kê toàn hệ thống; Giáo viên xem lớp phụ trách; Học viên xem tiến độ bản thân. Cấu hình hệ thống chỉ dành cho Admin.

**Quy tắc bảo mật:** Ẩn nút trên giao diện không được xem là kiểm soát phân quyền. Backend phải kiểm tra quyền ở từng endpoint và giới hạn dữ liệu theo lớp/ownership.

## 5. Yêu cầu chức năng

Mức ưu tiên: **P0** = cần có để demo luồng chính; **P1** = nên hoàn thành trong đồ án; **P2** = mở rộng/nghiên cứu. Ưu tiên là đề xuất triển khai, không thay thế phạm vi học thuật đã nêu.

### 5.1 Tài khoản, xác thực và phân quyền

- **AUTH-01 (P0):** Người dùng có thể đăng nhập và đăng xuất.
- **AUTH-02 (P0):** Học viên có thể tự đăng ký; tài khoản Admin/Manager/Teacher được Admin tạo hoặc cấp quyền. API đăng ký công khai không được cho phép tự chọn vai trò đặc quyền.
- **AUTH-03 (P0):** Admin có thể tạo, xem, cập nhật, khóa/mở khóa tài khoản và gán một trong bốn vai trò.
- **AUTH-04 (P0):** Hệ thống xác thực quyền theo vai trò và phạm vi dữ liệu trước khi thực hiện thao tác.
- **AUTH-05 (P1):** Ghi nhận sự kiện đăng nhập thành công/thất bại ở mức phục vụ kiểm tra hệ thống, không ghi mật khẩu hoặc token thô vào log.

**Tiêu chí nghiệm thu:** Học viên không thể gọi API quản trị bằng cách tự sửa request; giáo viên A không thể xem/sửa lớp chỉ được phân công cho giáo viên B; tài khoản bị khóa không thể tiếp tục tạo phiên đăng nhập mới.

### 5.2 Quản lý khóa học, lớp học và học viên

- **COURSE-01 (P0):** Admin có thể tạo/cập nhật/ẩn hoặc lưu trữ khóa học.
- **CLASS-01 (P0):** Tạo lớp thuộc khóa học, quản lý mã lớp, tên lớp, lịch học, thời gian bắt đầu/kết thúc, trạng thái và sức chứa nếu có.
- **CLASS-02 (P0):** Phân công một hoặc nhiều giáo viên cho lớp.
- **CLASS-03 (P0):** Ghi danh học viên vào lớp, xem danh sách và trạng thái ghi danh.
- **CLASS-04 (P0):** Giáo viên chỉ được sửa nội dung và xem dữ liệu trong lớp được phân công.
- **CLASS-05 (P1):** Cán bộ quản lý xem tất cả lớp, giáo viên phụ trách, số học viên và trạng thái hoạt động.

### 5.3 Bài học, tài liệu và tiến độ nội dung

- **LESSON-01 (P0):** Tạo/sắp xếp/cập nhật bài học trong một khóa học.
- **LESSON-02 (P0):** Gắn tài nguyên như video, file nghe, tài liệu Word/PowerPoint/PDF hoặc URL bên ngoài.
- **LESSON-03 (P0):** Học viên đã ghi danh được xem nội dung được công bố.
- **LESSON-04 (P1):** Lưu trạng thái chưa bắt đầu/đang học/hoàn thành; có thể lưu thời điểm hoặc vị trí video gần nhất khi áp dụng.
- **LESSON-05 (P1):** Giáo viên giao bài tập có thời lượng/hạn nộp và xem tình trạng nộp của học viên.

### 5.4 Ngân hàng câu hỏi

- **QB-01 (P0):** Tạo, xem, cập nhật, lưu trữ câu hỏi với kỹ năng, chủ đề, độ khó, người tạo và trạng thái nháp/đã công bố.
- **QB-02 (P0):** Hỗ trợ tối thiểu các dạng: trắc nghiệm 4 đáp án, điền đáp án, đúng/sai/không có thông tin, ghép nối, trả lời ngắn và viết đoạn văn/tải tệp.
- **QB-03 (P0):** Hỗ trợ nhóm câu hỏi dùng chung phần đọc/nghe/hướng dẫn; Listening có thể gắn file nghe.
- **QB-04 (P0):** Lưu đáp án chuẩn, đáp án được chấp nhận, giải thích và rubric chấm riêng khỏi dữ liệu trả về cho học viên trước thời điểm cho phép.
- **QB-05 (P1):** Import/export ngân hàng câu hỏi bằng Excel (.xlsx) theo template được tài liệu hóa; trả báo cáo các dòng lỗi thay vì âm thầm bỏ qua.
- **QB-06 (P1):** Lọc câu hỏi theo kỹ năng, chủ đề, độ khó, dạng câu hỏi và trạng thái.

### 5.5 Đề luyện tập, bài tập và đề thi thử

- **ASSESS-01 (P0):** Tạo hoạt động thuộc loại luyện tập, bài tập hoặc thi thử.
- **ASSESS-02 (P0):** Chia hoạt động thành các phần (section); mỗi phần có kỹ năng, hướng dẫn, thứ tự và thời lượng tùy chọn. Đề full test có thể gồm nhiều kỹ năng.
- **ASSESS-03 (P0):** Chọn câu hỏi thủ công hoặc chọn tự động theo các tiêu chí như kỹ năng, chủ đề, độ khó và số lượng.
- **ASSESS-04 (P0):** Khi công bố đề, đóng băng nội dung/đáp án/rubric đã chọn để sửa câu hỏi gốc không làm thay đổi bài thi đã giao hoặc lịch sử đã làm.
- **ASSESS-05 (P0):** Cấu hình thời gian, thời gian mở/đóng, số lần làm và chính sách công bố đáp án/kết quả.
- **ASSESS-06 (P0):** Chỉ học viên trong phạm vi lớp/khóa phù hợp mới có quyền làm bài được giao.

### 5.6 Làm bài có thời gian

- **ATTEMPT-01 (P0):** Học viên bắt đầu lượt làm bài; backend tạo thời điểm bắt đầu và deadline có thẩm quyền.
- **ATTEMPT-02 (P0):** Lưu câu trả lời qua API autosave để giảm nguy cơ mất bài khi reload/mất mạng.
- **ATTEMPT-03 (P0):** Backend từ chối hoặc xử lý nhất quán dữ liệu được gửi sau deadline; không tin thời gian đồng hồ phía trình duyệt.
- **ATTEMPT-04 (P0):** Khi học viên nộp hoặc hết giờ, lưu bài, xác định trạng thái nộp và khóa chỉnh sửa.
- **ATTEMPT-05 (P0):** API bắt đầu/nộp bài phải chống tạo bản ghi trùng khi client retry.
- **ATTEMPT-06 (P0):** Endpoint dành cho học viên không trả đáp án chuẩn, điểm đáp án hay rubric nội bộ trước thời điểm công bố.

### 5.7 Chấm điểm và trả kết quả

- **GRADE-01 (P0):** Tự động chấm dạng Listening/Reading có đáp án xác định, bao gồm chuẩn hóa khoảng trắng/chữ hoa-thường theo cấu hình câu hỏi.
- **GRADE-02 (P0):** Writing/Speaking được đưa vào trạng thái chờ chấm; giáo viên nhập điểm, nhận xét và có thể đính kèm tệp đã nhận xét/chỉnh sửa.
- **GRADE-03 (P0):** Chỉ giáo viên có quyền trong lớp được chấm bài đó; các thay đổi điểm cần lưu người chấm và thời điểm chấm.
- **GRADE-04 (P0):** Học viên chỉ xem kết quả/đáp án sau khi được phép theo cấu hình đề và trạng thái chấm.
- **GRADE-05 (P1):** Lưu rubric theo tiêu chí cho Writing/Speaking, cho phép giáo viên nhận xét tổng quát và theo tiêu chí.
- **GRADE-06 (P1):** Nếu cung cấp quy đổi band, dùng bảng mapping có phiên bản và đã được nhóm xác minh; hiển thị nhãn “ước tính/tham khảo”. Không tự suy diễn bảng điểm chính thức.

### 5.8 Tệp và tệp nộp bài

- **FILE-01 (P0):** Upload tài liệu học tập và bài nộp Writing/Speaking theo danh sách loại file cho phép.
- **FILE-02 (P0):** Lưu metadata tệp trong MySQL; file nhị phân lưu trên local storage ở môi trường phát triển qua một lớp dịch vụ có thể thay bằng object storage.
- **FILE-03 (P0):** Kiểm tra dung lượng, phần mở rộng, MIME thực tế và quyền truy cập; không dùng tên file người dùng gửi làm đường dẫn lưu trực tiếp.
- **FILE-04 (P0):** File private chỉ được tải qua endpoint đã xác thực và kiểm tra quyền, trừ tài nguyên đã chủ động đánh dấu công khai.
- **FILE-05 (P1):** Hỗ trợ tối thiểu Word, PowerPoint, PDF và video/file audio theo cấu hình môi trường; giới hạn dung lượng phải được ghi trong README/.env.example.

### 5.9 Theo dõi tiến độ và báo cáo

- **PROGRESS-01 (P0):** Lưu trạng thái hoàn thành bài học và lịch sử làm bài của từng học viên.
- **PROGRESS-02 (P0):** Lưu điểm, thời gian làm, trạng thái nộp và trạng thái chờ chấm/đã chấm.
- **PROGRESS-03 (P1):** Cán bộ quản lý xem số học viên, số bài đã làm, tỷ lệ hoàn thành và tổng quan điểm theo khóa/lớp.
- **PROGRESS-04 (P1):** Giáo viên xem tiến độ, bài chưa nộp và hàng đợi chấm của lớp được giao.
- **PROGRESS-05 (P1):** Học viên xem dashboard cá nhân, lịch sử luyện tập/thi thử và feedback đã được công bố.

### 5.10 Hỏi đáp và Import/Export

- **COMM-01 (P1):** Học viên tạo câu hỏi/thảo luận trong lớp; giáo viên và học viên có quyền trả lời theo chính sách lớp.
- **COMM-02 (P1):** Backend kiểm tra thành viên lớp trước khi cho xem hoặc đăng bài.
- **IO-01 (P1):** Import/export `.xlsx` cho các thực thể được hỗ trợ, ưu tiên ngân hàng câu hỏi và danh sách học viên.
- **IO-02 (P1):** Quy trình import có validate trước khi ghi dữ liệu, báo lỗi theo dòng và tránh tạo dữ liệu dở dang khi file lỗi nghiêm trọng.

### 5.11 AI và cá nhân hóa học tập

- **AI-01 (P2/nghiên cứu):** Kiến trúc cho phép bổ sung dịch vụ phân tích kết quả/cá nhân hóa trong tương lai.
- **AI-02 (P2/nghiên cứu):** Phiên bản MVP vẫn phải có thống kê dựa trên dữ liệu thật; không được giả lập kết quả AI như thể đã tích hợp mô hình.
- **AI-03 (P2/nghiên cứu):** Nếu sau này tích hợp AI, cần ghi rõ dữ liệu được gửi ra ngoài, chi phí, giới hạn, cơ chế đồng ý và cách xử lý lỗi dịch vụ.

## 6. Quy trình người dùng chính

### 6.1 Học viên làm bài thi thử

1. Đăng nhập và mở danh sách lớp/hoạt động được phép truy cập.
2. Mở thông tin đề, xem kỹ năng, thời lượng, số lượt và quy định.
3. Bắt đầu bài; backend tạo attempt và deadline.
4. Frontend hiển thị bộ đếm ngược, tải nội dung câu hỏi và autosave câu trả lời.
5. Học viên nộp bài hoặc backend tự nộp khi hết giờ.
6. Listening/Reading được chấm tự động; Writing/Speaking chuyển trạng thái chờ giáo viên chấm.
7. Học viên xem kết quả, đáp án và nhận xét đúng với chính sách công bố.

### 6.2 Giáo viên giao/chấm bài

1. Mở lớp được phân công.
2. Tạo/cập nhật bài học hoặc hoạt động đánh giá; chọn câu hỏi, thời gian và hạn nộp.
3. Công bố hoạt động cho học viên phù hợp.
4. Theo dõi lượt nộp và bài còn thiếu.
5. Chấm Writing/Speaking, nhập điểm và nhận xét; có thể tải lên tệp đã chú thích.
6. Học viên xem kết quả sau khi giáo viên hoàn tất/công bố.

### 6.3 Admin chuẩn bị hệ thống

1. Thiết lập database và cấu hình môi trường.
2. Tạo Admin đầu tiên bằng script CLI có hash mật khẩu, không hard-code credential trong SQL hoặc repository.
3. Tạo người dùng/khóa học/lớp và cấp quyền.
4. Tạo ngân hàng câu hỏi, kiểm tra đáp án/rubric, công bố đề.

## 7. Quy tắc nghiệp vụ quan trọng

1. **Phân quyền phía server:** mọi endpoint cần xác thực; endpoint cần quyền đặc biệt phải kiểm tra vai trò và phạm vi lớp/ownership.
2. **Vai trò công khai:** đăng ký công khai chỉ tạo Student; không nhận `role_id` tùy ý từ request.
3. **Đáp án riêng tư:** answer key/rubric nội bộ không được trả về trong câu hỏi công khai hoặc trước thời điểm được phép xem.
4. **Thời gian bài thi:** deadline tính và lưu ở backend; thời gian frontend chỉ để hiển thị. Nộp bài phải idempotent.
5. **Đóng băng bài thi:** đề đã công bố phải dùng snapshot câu hỏi/đáp án/rubric để bảo toàn tính tái lập.
6. **Điểm Writing/Speaking:** là điểm do giáo viên nhập ở phiên bản MVP; không tự tuyên bố chấm bằng AI.
7. **Xóa dữ liệu:** ưu tiên archive/soft-delete với khóa học, lớp, câu hỏi và tài khoản đã có lịch sử; không làm mất dấu vết kết quả thi.
8. **Ghi danh:** học viên chỉ làm hoạt động gắn với lớp/khóa được phép, trừ hoạt động luyện tập public do Admin chủ động công bố.
9. **Import:** dữ liệu đầu vào phải được validate; không thực thi công thức Excel hoặc tin nội dung file như dữ liệu đã an toàn.
10. **Tệp:** dùng ID/storage key do hệ thống sinh; không tin đường dẫn/tên tệp từ client.
11. **Band IELTS:** chỉ quy đổi khi có bảng dữ liệu được xác minh và phiên bản hóa; nếu chưa có thì hiển thị điểm thô/tỷ lệ đúng.

## 8. Kiến trúc giải pháp đề xuất

### 8.1 Nguyên tắc

- Dùng **modular monolith** thay vì microservices: phù hợp nhóm 2 người, đơn giản cho triển khai và demo nhưng vẫn chia module rõ ràng.
- REST API versioned theo `/api/v1`, JSON request/response.
- Backend JavaScript trên Node.js + Express; truy cập MySQL qua `mysql2/promise` với connection pool và prepared statements.
- Tách routes/controllers, services (nghiệp vụ), repositories/data access, middleware, validators và shared utilities.
- Dùng transaction cho các thao tác nhiều bảng như tạo attempt, submit attempt, import dữ liệu và lưu kết quả chấm.
- Dùng storage adapter để phát triển bằng local disk; không thiết kế API phụ thuộc cứng vào thư mục upload.

### 8.2 Sơ đồ logic

```text
React SPA (JavaScript)
  └─ API client / Auth state / Pages & components
          │ HTTPS + REST JSON (/api/v1)
          ▼
Node.js + Express API
  ├─ Auth & RBAC middleware
  ├─ Users / Courses / Classes / Lessons
  ├─ Question Bank / Assessments / Attempts
  ├─ Grading / Progress / Analytics
  ├─ File service / Import-export / Discussions
  ├─ Validation / Error handling / Audit logging
  └─ Service + Repository layers
          │ mysql2 connection pool (parameterized SQL)
          ▼
        MySQL
          └─ metadata, users, content, questions, attempts, scores, audit

File binary storage: local ./storage/uploads in development
                    (replaceable by object storage later)
```

### 8.3 Công nghệ đề xuất

| Thành phần | Đề xuất | Lý do |
|---|---|---|
| Frontend scaffold | React + Vite + JavaScript | FE teammate có thể pull và bắt đầu làm độc lập |
| Backend | Node.js LTS + Express | REST API đơn giản, dễ demo và dễ học/debug |
| Database driver | `mysql2/promise` | Connection pool, promise/async-await, prepared statements |
| Validation | Zod hoặc thư viện tương đương | Kiểm tra input có cấu trúc trước khi vào service |
| Authentication | bcrypt + JWT access token + refresh token qua HttpOnly cookie | Không lưu mật khẩu thô; giảm lộ refresh token qua JavaScript |
| Security | Helmet, CORS allowlist, rate limit cho auth, centralized error handler | Baseline cho API web |
| File handling | Multer hoặc tương đương + storage service | Upload có kiểm soát, giới hạn dung lượng/loại file |
| Testing | Node test runner/Jest/Vitest + Supertest tùy chọn | Unit/integration test cho service/API trọng yếu |
| API documentation | OpenAPI/Swagger | FE và BE thống nhất contract |

Không cần chia microservices, Redis, message broker hoặc AI service trong giai đoạn đầu trừ khi có lý do cụ thể.

### 8.4 Cấu trúc repository đề xuất

```text
ielts-elearning/
├── README.md, CLAUDE_PROMPT.md, .gitignore
├── docs/   (PRD.md, API_CONTRACT.md, architecture.md)
├── sql/    (ordered database setup scripts)
├── backend/
│   ├── src/ (config, routes/v1, controllers, services, repositories,
│   │         middleware, validators, utils, modules)
│   ├── scripts/seedAdmin.js
│   └── tests/
└── frontend/
    └── src/ (api, app, components, features, layouts, pages)
```

Đây là cấu trúc gợi ý; có thể điều chỉnh nhưng cần giữ phân tách trách nhiệm và ghi rõ trong README.

## 9. Mô hình dữ liệu đề xuất

Các bảng cốt lõi:

- **Identity:** `roles`, `users`, `refresh_tokens`, `login_events`.
- **Learning structure:** `courses`, `classes`, `class_teachers`, `class_enrollments`, `lessons`, `files`, `lesson_resources`, `lesson_progress`.
- **Question bank:** `skills`, `topics`, `question_groups`, `questions`.
- **Assessments:** `assessments`, `assessment_sections`, `assessment_questions` (có snapshot nội dung/đáp án/rubric khi công bố).
- **Attempts and grading:** `assessment_attempts`, `attempt_answers`, `attempt_files`.
- **Collaboration / operations:** `discussion_threads`, `discussion_replies`, `import_jobs`, `audit_logs`, `system_settings`.

Các quan hệ quan trọng:

- Một Course có nhiều Class và Lesson.
- Một Class thuộc một Course; một Class có thể có nhiều Teacher và Student thông qua bảng liên kết.
- Một Lesson có nhiều Resource/File.
- Một Question thuộc Skill, có thể thuộc Topic và Question Group.
- Một Assessment có nhiều Section; Section có nhiều Assessment Question.
- Một Student có nhiều Attempt; Attempt có nhiều Answer; Answer có thể đính kèm nhiều File.
- Tiến độ Lesson được lưu theo ghi danh lớp để theo dõi chính xác phạm vi học.

**Lưu ý thiết kế:** `content_json`, `answer_key_json` và `rubric_json` cho phép hỗ trợ nhiều dạng câu hỏi mà không phải thay schema ở mỗi dạng mới. Backend phải validate cấu trúc JSON theo `question_type`; không được trả `answer_key_json` hoặc snapshot đáp án trong payload cho học viên khi chưa được phép.

## 10. API contract mức cao

Tất cả endpoint nghiệp vụ đặt dưới `/api/v1`. Danh sách dưới đây là contract định hướng; Claude cần triển khai route thực tế và đồng bộ OpenAPI.

| Module | Endpoint minh họa | Mục tiêu |
|---|---|---|
| Auth | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET /auth/me` | Đăng ký học viên, phiên đăng nhập |
| Users | `GET/POST /users`, `GET/PATCH /users/:id`, `PATCH /users/:id/status` | Admin quản trị tài khoản |
| Courses | `GET/POST /courses`, `GET/PATCH /courses/:id` | Quản lý khóa học |
| Classes | `GET/POST /classes`, `GET/PATCH /classes/:id`, endpoints assign teacher/enrollment | Quản lý lớp |
| Lessons | `GET/POST /courses/:id/lessons`, `PATCH /lessons/:id`, endpoints resources/progress | Nội dung và tiến độ |
| Questions | `GET/POST /questions`, `GET/PATCH /questions/:id`, import/export | Ngân hàng câu hỏi |
| Assessments | `GET/POST /assessments`, `PATCH /assessments/:id`, `POST /assessments/:id/publish` | Tạo và công bố hoạt động |
| Attempts | `POST /assessments/:id/attempts`, `PUT /attempts/:id/answers/:questionId`, `POST /attempts/:id/submit` | Làm/nộp bài |
| Results | `GET /attempts/:id/result`, `GET /me/attempts` | Kết quả/lịch sử |
| Grading | `GET /grading/queue`, `PATCH /answers/:id/grade` | Giáo viên chấm Writing/Speaking |
| Progress | `GET /analytics/overview`, `/classes/:id/progress`, `/me/progress` | Dashboard và thống kê |
| Files | `POST /files`, `GET /files/:id/download` | Upload/download được kiểm soát quyền |
| Discussions | `GET/POST /classes/:id/discussions`, reply endpoints | Hỏi đáp trong lớp |

### 10.1 Quy ước response

- Danh sách nên có pagination (`page`, `pageSize`) và metadata nhất quán.
- Dùng HTTP status code phù hợp (`200`, `201`, `204`, `400`, `401`, `403`, `404`, `409`, `422`, `429`, `500`).
- Lỗi có cấu trúc ổn định, ví dụ `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "details": [] }, "requestId": "..." }`.
- Không trả stack trace, SQL error, password hash, JWT/refresh token hoặc đáp án nội bộ trong response.
- Dùng ISO 8601 cho thời gian; thống nhất timezone lưu DB (UTC khuyến nghị) và chuyển đổi khi hiển thị.

## 11. Yêu cầu phi chức năng

### 11.1 Bảo mật

- Hash mật khẩu bằng bcrypt/Argon2; không lưu mật khẩu rõ.
- SQL phải parameterized; không nối chuỗi input người dùng trực tiếp vào query.
- Kiểm tra role + resource ownership/assignment trong backend.
- Validate body, params, query, file và enum ở server.
- Secrets chỉ đặt trong `.env`, có `.env.example` không chứa secret thật.
- CORS allowlist; giới hạn tốc độ các endpoint xác thực; dùng Helmet và centralized error handling.
- Không commit upload thực, database dump có dữ liệu cá nhân hoặc credential.
- Dữ liệu file private phải được authorization trước khi tải.

### 11.2 Độ tin cậy và dữ liệu

- Dùng transaction cho luồng ghi nhiều bảng.
- Ràng buộc FK, unique key, index theo truy vấn phổ biến.
- Lỗi không được để trạng thái attempt ở trạng thái mâu thuẫn; có thể retry an toàn khi autosave/submit.
- Tự nộp khi hết hạn phải được xử lý trong endpoint khi client gọi lại và/hoặc một cơ chế server được tài liệu hóa; không chỉ dựa vào JavaScript countdown phía client.
- Dữ liệu lịch sử thi đã nộp/chấm không thay đổi khi chỉnh sửa câu hỏi gốc.

### 11.3 Hiệu năng và khả năng bảo trì

- Pagination cho endpoint danh sách.
- Connection pool, không mở connection mới cho từng query không cần thiết.
- Không trả cả binary file trong JSON; dùng endpoint tải tệp.
- Log có request ID, nhưng không ghi secret/answer key.
- Mỗi module có trách nhiệm rõ; business logic không đặt hết trong controller.
- Tạo test cho auth/RBAC, chấm Listening/Reading, deadline, submit idempotency và chấm Writing/Speaking.

### 11.4 Khả năng sử dụng và khả năng tích hợp

- API được mô tả bằng Swagger/OpenAPI hoặc tài liệu tương đương.
- Cấu hình FE base URL qua environment variable.
- Lỗi validate và quyền cần có message rõ ràng để FE hiển thị.
- README phải hướng dẫn người khác clone, cấu hình, chạy SQL, seed Admin và chạy frontend/backend.

## 12. Yêu cầu kiểm thử và nghiệm thu

### 12.1 Kiểm thử chức năng tối thiểu

1. Học viên đăng ký/đăng nhập thành công; đăng ký không tạo được Admin/Teacher/Manager.
2. Admin tạo user, khóa user, tạo course/class, phân công teacher và ghi danh student.
3. Giáo viên không xem hoặc sửa được lớp ngoài phạm vi của mình.
4. Tạo question cho ít nhất các dạng multiple choice, fill blank, true/false/not given, matching, short answer và file/essay.
5. Tạo assessment có nhiều section, thời gian và công bố đáp án theo cấu hình.
6. Học viên start attempt, autosave, submit; refresh không làm mất các answer đã lưu.
7. Sau deadline, bài bị khóa/nộp tự động theo quy tắc đã ghi.
8. Listening/Reading được chấm đúng với đáp án thử; Writing/Speaking chuyển vào queue chờ chấm.
9. Giáo viên chấm bài và học viên xem feedback sau công bố.
10. File upload từ chối file không hợp lệ/quá dung lượng; user không có quyền không thể tải file private.
11. Thống kê và tiến độ hiển thị theo đúng phạm vi user.
12. SQL scripts chạy theo đúng thứ tự trên môi trường MySQL mục tiêu; README tái hiện được.

### 12.2 Tiêu chí hoàn tất một feature

- Code có comment giải thích **quyết định logic không hiển nhiên**, kiểm tra bảo mật và các đoạn xử lý nghiệp vụ quan trọng; không cần comment cho từng dòng hiển nhiên.
- Có validation, lỗi có cấu trúc, kiểm tra quyền và test phù hợp.
- Không còn endpoint placeholder được mô tả nhầm là hoàn chỉnh.
- README/API docs được cập nhật; FE scaffold có thể chạy độc lập dù một số trang còn placeholder.

## 13. Thứ tự triển khai đề xuất

1. **Foundation:** repository, environment, database scripts, error handling, logging, health check, API docs.
2. **Identity & RBAC:** user/role, login/refresh/logout, middleware, tạo Admin đầu tiên.
3. **Learning management:** courses/classes/teachers/enrollments/lessons/files/progress.
4. **Question bank:** skills/topics/groups/questions, validation theo loại câu hỏi.
5. **Assessment engine:** publish/snapshot, start attempt, deadline, autosave, submit/idempotency.
6. **Grading/results:** auto-mark Listening/Reading, manual grading Writing/Speaking, result visibility.
7. **Analytics & collaboration:** progress dashboards, class discussions, import/export.
8. **Hardening:** authorization tests, upload security, README, API docs, demo dataset và rehearsal.

## 14. Rủi ro và cách giảm thiểu

| Rủi ro | Tác động | Giảm thiểu |
|---|---|---|
| Scope quá lớn cho nhóm 2 người | Không hoàn thành được luồng demo | Ưu tiên end-to-end: login → class/assessment → attempt → grading/result |
| Dạng câu hỏi quá đa dạng | Schema/API phức tạp | Dùng cấu trúc content JSON có schema validation theo question type và chỉ thêm format cần thiết |
| Đáp án bị lộ trước khi nộp | Mất tính công bằng | Tách DTO public/admin; test payload cho role Student |
| Deadline chỉ dựa ở FE | Có thể gian lận hoặc bài không tự nộp | Deadline server-side, check trên mọi save/submit và cơ chế xử lý attempt hết hạn |
| Upload video nặng | Vượt dung lượng máy/hosting | Cấu hình limit; storage adapter; ghi rõ giới hạn trong UI/README |
| Điểm band quy đổi không chính xác | Hiểu nhầm kết quả như điểm chính thức | Không hard-code mapping chưa xác minh; để raw score hoặc band ước tính có nguồn/version |
| AI tốn thời gian/chi phí | Trễ hạng mục chính | Để AI là hạng mục nghiên cứu/mở rộng; MVP dùng analytics dựa trên quy tắc rõ ràng |

## 15. Giả định triển khai

React được chọn cho FE theo đề cương; thành viên còn lại phụ trách phần lớn giao diện, trong khi Claude tập trung backend và tạo scaffold/contract cần thiết. Backend dùng Node.js + Express với JavaScript thuần, không chuyển sang TypeScript nếu chưa được nhóm đồng ý. Học viên được tự đăng ký; các tài khoản có quyền cao do Admin cấp. Môi trường local dùng MySQL và local disk cho upload; khi deploy có thể thay storage/biến môi trường.

AI là hướng nghiên cứu/mở rộng, không bắt buộc tích hợp mô hình ngoài để hoàn thành core flow. Kết quả band IELTS, nếu có, chỉ là ước tính và phải dựa trên bảng quy đổi đã kiểm chứng.

---

## Phụ lục A - Mẫu JSON nội dung câu hỏi

Ví dụ minh họa cho `content_json` của câu multiple choice:

```json
{
  "prompt": "What is the main purpose of the announcement?",
  "options": [
    { "id": "A", "text": "To announce a schedule change" },
    { "id": "B", "text": "To request payment" },
    { "id": "C", "text": "To introduce a new teacher" },
    { "id": "D", "text": "To cancel a course" }
  ],
  "allowMultiple": false
}
```

Ví dụ đáp án nội bộ (không trả về cho học viên trước thời điểm được phép):

```json
{ "acceptedOptionIds": ["A"] }
```

Backend cần validate `content_json` và `answer_key_json` theo loại câu hỏi; ví dụ trên không thay thế schema validation.
