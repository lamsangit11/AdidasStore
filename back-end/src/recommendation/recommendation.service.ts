import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { Order } from '../order/schema/order.shema';
import { Review } from '../review/schema/review.shema';
import { Product } from '../product/schema/product.shema';
const Sentiment = require('sentiment');


@Injectable()
export class RecommendationService {
  private sentiment = new Sentiment(); // Khởi tạo sentiment analyzer

  constructor(
    @InjectModel(Order.name) private orderModel: Model<Order>,
    @InjectModel(Review.name) private reviewModel: Model<Review>,
    @InjectModel(Product.name) private productModel: Model<Product>,
  ) {}

  // BƯỚC 1: Xây dựng ma trận tương tác user-product
  async buildUserProductMatrix() {
    const orders = await this.orderModel.find().lean();
    const reviews = await this.reviewModel.find().lean();

    const matrix: Record<string, Record<string, number>> = {};

    // Ghi nhận sản phẩm mà user đã mua (điểm mặc định là 1)
    for (const order of orders) {
      const userId = order.userId.toString();
      if (!matrix[userId]) matrix[userId] = {};

      for (const item of order.products) {
        const productId = item.productId.toString();
        matrix[userId][productId] = 1;
      }
    }

    // Cộng thêm điểm từ review nếu người dùng đã từng mua sản phẩm
    for (const review of reviews) {
      const userId = review.userId.toString();
      const productId = review.productId.toString();
      const rate = review.rate;
      const comment = review.comment || '';

      // Chỉ xét review nếu user đã từng mua sản phẩm
      if (matrix[userId] && matrix[userId][productId]) {
        // Phân tích sentiment trong comment
        const sentimentResult = this.sentiment.analyze(comment);
        const sentimentScore = sentimentResult.score; // giá trị có thể từ -5 đến +5

        // Cộng điểm: rate (1-5) + sentiment * hệ số
        let totalScore = rate;

        if (sentimentScore !== 0) {
          totalScore += sentimentScore * 0.5; // hệ số 0.5 để tránh bias quá lớn
        }

        // Cộng thêm điểm vào ma trận, giới hạn tối đa là 10
        matrix[userId][productId] = Math.min(matrix[userId][productId] + totalScore, 10);
      }
    }

    return matrix;
  }

  // BƯỚC 2: Tính độ tương đồng cosine giữa 2 vector
  cosineSimilarity(a: number[], b: number[]): number {
    const dot = a.reduce((sum, val, idx) => sum + val * b[idx], 0);
    const magA = Math.sqrt(a.reduce((sum, val) => sum + val * val, 0));
    const magB = Math.sqrt(b.reduce((sum, val) => sum + val * val, 0));
    return magA && magB ? dot / (magA * magB) : 0;
  }

  // BƯỚC 3: Gợi ý sản phẩm cho user
  async getRecommendations(userId: string, topK = 3): Promise<Product[]> {
    const matrix = await this.buildUserProductMatrix();
    const allUsers = Object.keys(matrix);
    const currentUserVector = matrix[userId];

    if (!currentUserVector) return [];

    const currentProducts = Object.keys(currentUserVector);

    // Tính độ tương đồng giữa user hiện tại với các user khác
    const similarities: { userId: string; similarity: number }[] = [];

    for (const otherUserId of allUsers) {
      if (otherUserId === userId) continue;

      const otherVector = matrix[otherUserId];

      // Tập hợp tất cả productId có thể
      const allProductIds = Array.from(
        new Set([...Object.keys(currentUserVector), ...Object.keys(otherVector)]),
      );

      // Tạo vector điểm tương ứng
      const vecA = allProductIds.map(pid => currentUserVector[pid] || 0);
      const vecB = allProductIds.map(pid => otherVector[pid] || 0);

      // Tính cosine similarity
      const similarity = this.cosineSimilarity(vecA, vecB);

      similarities.push({ userId: otherUserId, similarity });
    }

    // Chọn top K user có độ tương đồng cao nhất
    const topUsers = similarities
      .sort((a, b) => b.similarity - a.similarity)
      .slice(0, topK);

    const productScores: Record<string, number> = {};

    // Dựa vào top K user tương đồng để tìm các sản phẩm gợi ý
    for (const user of topUsers) {
      const otherProducts = matrix[user.userId];
      for (const productId in otherProducts) {
        if (!currentProducts.includes(productId)) {
          const score = otherProducts[productId] * user.similarity;
          productScores[productId] = (productScores[productId] || 0) + score;
        }
      }
    }

    // Sắp xếp sản phẩm theo điểm gợi ý giảm dần
    const sortedProductIds = Object.entries(productScores)
      .sort((a, b) => b[1] - a[1])
      .map(([productId]) => productId);

    // Lấy thông tin sản phẩm
    const topProductIds = sortedProductIds.slice(0, topK);
    const products = await this.productModel.find({ _id: { $in: topProductIds } }).lean();

    // Đảm bảo đúng thứ tự
    const productsOrdered = topProductIds
      .map(id => products.find(p => p._id.toString() === id))
      .filter(p => p !== undefined);

    return productsOrdered as Product[];
  }
}
